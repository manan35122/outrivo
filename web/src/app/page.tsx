import CoralGlow from "@/components/coral-glow";
import Link from "next/link";
import ProductScene, { DemoOutreach } from "@/components/product-scene";
import { LandingSession, LandingAccountLink } from "@/components/landing-session";

function Brand({ light = false }: { light?: boolean }) {
  return <Link href="/" aria-label="Outrivo home" className={"lp-brand" + (light ? " light" : "")}><span className="brand-mark" aria-hidden="true" /><span>outrivo<span className="brand-period">.</span></span></Link>;
}
function Arrow() {
  return <span className="lp-arrow" aria-hidden="true">↗</span>;
}

export default function Home() {
  return (
    <LandingSession><div className="lp">
      <a href="#main-content" className="skip-link">Skip to content</a>
      <header className="lp-header">
        <Brand />
        <nav aria-label="Main navigation">
          <a href="#product">Product</a>
          <a href="#workflow">How it works</a>
        </nav>
        <div className="lp-header-actions">
          <LandingAccountLink href="/login" className="lp-login" hideWhenSignedIn>Sign in</LandingAccountLink>
          <LandingAccountLink href="/signup" className="lp-button lp-button-dark">Get started <Arrow /></LandingAccountLink>
        </div>
      </header>

      <main id="main-content">
        <section className="lp-hero">
          <CoralGlow />
          <div className="lp-hero-content">
            <p className="lp-kicker"><span className="lp-kicker-dot" /> AI-powered sales workspace</p>
            <h1>Find prospects.<br />Start <span>conversations.</span></h1>
            <p className="lp-hero-description">Discover businesses, organize your leads and write thoughtful outreach. From first search to first conversation, in one workspace.</p>
            <div className="lp-hero-actions">
              <LandingAccountLink href="/signup" className="lp-button lp-button-accent">Create your workspace <Arrow /></LandingAccountLink>
              <a href="#product" className="lp-button lp-button-ghost">Explore the product <span aria-hidden="true">↓</span></a>
            </div>
            <p className="lp-hero-note">Free to start, with no payment setup required.</p>
          </div>
          <ProductScene />
        </section>

        <div className="lp-workflow-strip" aria-label="Outrivo workflow">
          <span>Discover prospects</span><span className="lp-strip-arrow" aria-hidden="true">→</span>
          <span>Build your pipeline</span><span className="lp-strip-arrow" aria-hidden="true">→</span>
          <span>Draft outreach</span><span className="lp-strip-arrow" aria-hidden="true">→</span>
          <span>Follow up</span>
        </div>

        <section id="product" className="lp-section lp-product">
          <div className="lp-section-heading">
            <h2>Everything between a lead<br className="lp-desktop-break" /> and a conversation.</h2>
            <p>Less scattered research and spreadsheet work. More time to build meaningful relationships.</p>
          </div>
          <div className="lp-product-grid">
            <article className="lp-feature lp-feature-discover">
              <div className="lp-feature-copy">
                <span className="lp-feature-tag">Lead discovery</span>
                <h3>Find businesses worth talking to.</h3>
                <p>Search public listings by location and industry, or add leads from your own CSV. Review their details before contacting them.</p>
              </div>
              <div className="lp-feature-art lp-discover-art" aria-hidden="true">
                <div className="lp-mini-window">
                  <div className="lp-mini-head"><span>Discover businesses</span><span className="lp-mini-search">⌕</span></div>
                  <div className="lp-mini-filters"><span>Islamabad <b>⌄</b></span><span>Dental clinics <b>⌄</b></span></div>
                  <div className="lp-mini-result"><i className="lp-check">✓</i><div><b>Northstar Dental</b><small>Public business listing · sample</small></div><span>↗</span></div>
                  <div className="lp-mini-result"><i className="lp-check checked">✓</i><div><b>Crescent Clinic</b><small>Public business listing · sample</small></div><span>↗</span></div>
                  <div className="lp-mini-result"><i className="lp-check empty" /><div><b>Oak Dental Studio</b><small>Public business listing · sample</small></div><span>↗</span></div>
                  <div className="lp-mini-bottom"><small>2 selected</small><b>Save leads →</b></div>
                </div>
              </div>
            </article>
            <article className="lp-feature lp-feature-pipeline">
              <div className="lp-feature-copy">
                <span className="lp-feature-tag">Pipeline</span>
                <h3>Keep every opportunity in sight.</h3>
                <p>Manage lead stages, contact details, saved conversations and next steps in a single CRM.</p>
              </div>
              <div className="lp-feature-art lp-pipeline-art" aria-hidden="true">
                <div className="lp-kanban">
                  {[
                    { name: "New", count: 8, items: ["Studio Atlas", "Crescent Clinic"], color: "mint" },
                    { name: "Contacted", count: 5, items: ["Oak & Co.", "Lumen Studio"], color: "gold" },
                    { name: "Meeting", count: 3, items: ["Northstar Dental"], color: "blue" },
                  ].map((column) => <div className="lp-kanban-column" key={column.name}>
                    <div><span className={"lp-stage-dot " + column.color} /> <b>{column.name}</b><small>{column.count}</small></div>
                    {column.items.map((item) => <div className="lp-kanban-item" key={item}><strong>{item}</strong><span>Lead · example</span><i /></div>)}
                  </div>)}
                </div>
              </div>
            </article>
            <article className="lp-feature lp-feature-outreach">
              <div className="lp-feature-copy">
                <span className="lp-feature-tag">AI outreach</span>
                <h3>Write the introduction, not the template.</h3>
                <p>Tell your assistant about your offer and audience. It helps draft relevant messages; you decide what to send and when.</p>
                <LandingAccountLink href="/signup" className="lp-text-link">Start drafting <Arrow /></LandingAccountLink>
              </div>
              <div className="lp-feature-art lp-outreach-art">
                <div className="lp-outreach-preview" aria-label="Example outreach draft"><DemoOutreach /></div>
              </div>
            </article>
          </div>
        </section>

        <section id="workflow" className="lp-section lp-how">
          <div className="lp-how-copy">
            <h2>Work the way<br />you actually sell.</h2>
            <p>Use conversational AI when it helps, and stay in control when it matters.</p>
            <LandingAccountLink href="/signup" className="lp-button lp-button-dark">Try Outrivo <Arrow /></LandingAccountLink>
          </div>
          <div className="lp-how-list">
            <div><span className="lp-how-icon">◎</span><section><h3>Set your target.</h3><p>Describe your business, offer and ideal customer. Outrivo remembers your preferences across conversations.</p></section></div>
            <div><span className="lp-how-icon">▦</span><section><h3>Build a real lead list.</h3><p>Discover public listings, import contacts and keep your pipeline up to date.</p></section></div>
            <div><span className="lp-how-icon">↗</span><section><h3>Review. Send. Follow up.</h3><p>Edit AI-generated drafts and open them in your email app. Nothing is sent automatically.</p></section></div>
          </div>
        </section>

        <section className="lp-cta">
          <CoralGlow />
          <div className="lp-cta-lines" aria-hidden="true" />
          <div><h2>Make your next<br />conversation count.</h2><p>Bring your business goals. Get your pipeline moving today.</p></div>
          <LandingAccountLink href="/signup" className="lp-button lp-button-accent">Create free workspace <Arrow /></LandingAccountLink>
        </section>
      </main>
      <footer className="lp-footer">
        <Brand />
        <span>© 2026 Outrivo</span>
        <nav aria-label="Footer links"><a href="#product">Product</a><a href="#workflow">Workflow</a><a href="mailto:mananarshad351@gmail.com">Contact</a><LandingAccountLink href="/login">Sign in</LandingAccountLink></nav>
      </footer>
    </div></LandingSession>
  );
}
