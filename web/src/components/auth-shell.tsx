import Link from "next/link";
import { DemoPipeline } from "@/components/product-scene";
import type { ReactNode } from "react";
export default function AuthShell({ children }: { children: ReactNode }) {
  return <div className="auth-layout">
    <div className="auth-brand-panel">
      <Link href="/" className="ws-brand"><span className="brand-mark" aria-hidden="true" /><strong>outrivo<span>.</span></strong></Link>
      <div>
        <h1>Your pipeline.<br /><span>Your next move.</span></h1>
        <p>Discover businesses, prepare outreach and stay on top of every conversation.</p>
        <div className="auth-preview-card">
          <div className="auth-preview-card-header"><span>Workspace overview</span><small>Sample data</small></div>
          <DemoPipeline compact />
        </div>
      </div>
      <small>Outrivo · AI sales workspace</small>
    </div>
    <main className="auth-form-panel"><Link href="/" className="ws-muted">← Back to home</Link>{children}</main>
  </div>;
}
