// Small CSV reader supporting quoted fields, escaped quotes, CRLF, and multiline values.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((v) => v.trim())) rows.push(row);
    row = [];
  };
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted || !field) quoted = !quoted;
      else field += c;
    } else if (c === "," && !quoted) endField();
    else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else field += c;
  }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  if (field || row.length) endRow();
  return rows;
}
export function importRows(text: string) {
  const [headers, ...rows] = parseCsv(text);
  if (!headers?.length || !rows.length)
    throw new Error("The CSV needs a header and at least one lead.");
  const keys = headers.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  if (!keys.includes("name") && !keys.includes("company"))
    throw new Error("Include a name or company column.");
  if (rows.length > 100) throw new Error("Import up to 100 rows at a time.");
  return rows.map((row) => {
    const result: Record<string, string> = {};
    [
      "name",
      "company",
      "industry",
      "city",
      "email",
      "phone",
      "website",
      "notes",
    ].forEach((k) => {
      const index = keys.indexOf(k);
      if (index >= 0 && row[index]?.trim()) result[k] = row[index].trim();
    });
    result.name = result.name || result.company || "";
    if (!result.name) throw new Error("Every lead needs a name or company.");
    return result;
  });
}
export function csvLine(values: unknown[]) {
  return values
    .map((v) => {
      let s = String(v ?? "");
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    })
    .join(",");
}
export function downloadCsv(name: string, rows: unknown[][]) {
  const url = URL.createObjectURL(
    new Blob([rows.map(csvLine).join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
