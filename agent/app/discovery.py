"""Small, cached searches of publicly mapped businesses; no guessed contact details."""
import json
import re
import threading
import time
import urllib.parse
import urllib.request

from .db import get_pool

# Approximate city bounding boxes (south, west, north, east); deliberately bounded.
CITIES = {
    "Islamabad": (33.57, 72.94, 33.79, 73.23),
    "Rawalpindi": (33.48, 72.91, 33.68, 73.20),
    "Lahore": (31.34, 74.17, 31.66, 74.50),
    "Karachi": (24.79, 66.89, 25.08, 67.29),
    "Faisalabad": (31.32, 72.98, 31.51, 73.21),
    "Multan": (30.11, 71.39, 30.29, 71.59),
    "Peshawar": (33.92, 71.38, 34.10, 71.67),
    "Quetta": (30.12, 66.90, 30.29, 67.10),
    "Sialkot": (32.43, 74.43, 32.56, 74.61),
}
CATEGORIES = {
    "dental": ("Dental clinics", ['["amenity"="dentist"]', '["healthcare"="dentist"]'], ("dental","dentist")),
    "clinic": ("Clinics", ['["amenity"="clinic"]', '["healthcare"="clinic"]', '["amenity"="doctors"]'], ("clinic","doctor")),
    "restaurant": ("Restaurants", ['["amenity"="restaurant"]'], ("restaurant","dining")),
    "cafe": ("Cafés", ['["amenity"="cafe"]'], ("cafe","coffee","café")),
    "gym": ("Gyms", ['["leisure"="fitness_centre"]'], ("gym","fitness")),
    "school": ("Schools", ['["amenity"="school"]'], ("school","academy")),
    "hotel": ("Hotels", ['["tourism"="hotel"]'], ("hotel","guesthouse")),
    "salon": ("Beauty salons", ['["shop"="beauty"]', '["shop"="hairdresser"]'], ("salon","beauty","hairdresser")),
    "solar": ("Solar installers", ['["craft"="solar_panel"]', '["shop"="solar_panels"]'], ("solar",)),
    "real_estate": ("Real estate agencies", ['["office"="estate_agent"]'], ("real estate","property")),
    "software": ("IT and software businesses", ['["office"="it"]'], ("software","it company","tech company")),
}
ATTRIBUTION = "© OpenStreetMap contributors · ODbL · https://www.openstreetmap.org/copyright"
_cache = {}
_lock = threading.Lock()
_last_search = 0.0


class DiscoveryError(Exception):
    pass


def _clean(value, limit):
    return str(value or "").strip()[:limit] or None


def search_public(city, category):
    """Explicit, small requests. Public Overpass is best effort; no automatic retries."""
    global _last_search
    if city not in CITIES or category not in CATEGORIES:
        raise DiscoveryError("Choose a supported city and business category.")
    key = (city, category)
    with _lock:
        now = time.monotonic()
        if key in _cache and now - _cache[key][0] < 900:
            return _cache[key][1]
        if now - _last_search < 8:
            raise DiscoveryError("Public directory is busy. Try again in a few seconds.")
        _last_search = now
    box = ",".join(str(x) for x in CITIES[city])
    label, filters, _ = CATEGORIES[category]
    query = "[out:json][timeout:12];(" + "".join(
        f'nwr{f}["name"]({box});' for f in filters
    ) + ");out tags 25;"
    request = urllib.request.Request(
        "https://ovp.dresel.systems/api-as/interpreter",
        data=urllib.parse.urlencode({"data": query}).encode(),
        headers={"User-Agent": "Outrivo/1.0 (https://outrivo.vercel.app; on-demand business directory)", "Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with urllib.request.urlopen(request, timeout=18) as response:
            if response.status != 200:
                raise DiscoveryError("Public directory unavailable.")
            data = json.loads(response.read(1_000_000))
    except (OSError, ValueError, TimeoutError) as exc:
        raise DiscoveryError("Public directory temporarily unavailable. You can still import or add leads manually.") from exc
    found = []
    seen_names = set()
    for item in data.get("elements", []):
        tags = item.get("tags", {})
        name = _clean(tags.get("name"), 200)
        if not name or name.casefold() in seen_names:
            continue
        kind, identifier = item.get("type"), item.get("id")
        if kind not in ("node", "way", "relation") or not isinstance(identifier, int):
            continue
        seen_names.add(name.casefold())
        email = _clean(tags.get("contact:email") or tags.get("email"), 320)
        if email and not re.fullmatch(r"[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+", email):
            email = None
        website = _clean(tags.get("contact:website") or tags.get("website"), 500)
        if website and not website.startswith(("https://", "http://")):
            website = None
        source_ref = f"https://www.openstreetmap.org/{kind}/{identifier}"
        found.append({"name": name, "company": name, "industry": label, "city": city,
                      "email": email, "phone": _clean(tags.get("contact:phone") or tags.get("phone"), 50),
                      "website": website, "source": "openstreetmap", "source_ref": source_ref,
                      "notes": "Public map listing; verify details and contact permissions before outreach. " + ATTRIBUTION})
        if len(found) >= 15:
            break
    with _lock:
        if len(_cache) > 100:
            _cache.clear()
        _cache[key] = (time.monotonic(), found)
    return found


def parse_query(query):
    q = query.casefold()
    city = next((c for c in CITIES if re.search(r"\b" + re.escape(c.casefold()) + r"\b", q)), None)
    category = next((key for key, (_, _, aliases) in CATEGORIES.items() if any(a in q for a in aliases)), None)
    if not category and re.search(r"\bit\b", q):
        category = "software"
    return city, category


def save_lead(user_id, lead):
    """Idempotent source/email deduplication; retain existing CRM notes/stage."""
    from . import crm
    with get_pool().connection() as conn, conn.transaction():
        crm.lock_account(conn,user_id)
        existing = crm.find_duplicate(conn,user_id,lead)
        if existing:
            return {k:existing[k] for k in ("id","name","company","industry","city","email","phone","source","source_ref","website","stage","notes")}
        row = conn.execute(
            """INSERT INTO leads (user_id,name,company,industry,city,email,phone,source,source_ref,website,notes)
            VALUES (%(user_id)s,%(name)s,%(company)s,%(industry)s,%(city)s,%(email)s,%(phone)s,%(source)s,%(source_ref)s,%(website)s,%(notes)s)
            ON CONFLICT DO NOTHING RETURNING id,name,company,industry,city,email,phone,source,source_ref,website,stage,notes""",
            {**lead, "user_id": user_id},
        ).fetchone()
        if not row:
            row = conn.execute(
                """SELECT id,name,company,industry,city,email,phone,source,source_ref,website,stage,notes FROM leads
                WHERE user_id=%s AND (source_ref=%s OR email=%s) ORDER BY id LIMIT 1""",
                (user_id, lead.get("source_ref"), lead.get("email")),
            ).fetchone()
    return row
