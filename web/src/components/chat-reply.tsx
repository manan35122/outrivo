import { memo, useState } from "react";
import Markdown from "react-markdown";

// Some models put all numbered companies in one paragraph.
export function formatReply(text: string) {
  return text.replace(/([^\n])[^\S\n]+(?=\d{1,3}[.)]\s+\*\*[^*\n]+\*\*)/g, "$1\n\n")
    .replace(/(\S) {2,}(?=(?:All saved|Saved to|Would you|Want me|I've saved)\b)/gi, "$1\n\n");
}

export const ChatReply = memo(function ChatReply({text}:{text:string}) {
  const [status,setStatus]=useState("Copy");
  async function copy(){
    try {await navigator.clipboard.writeText(text.replace(/\*\*([^*]+)\*\*/g,"$1"));setStatus("Copied");}
    catch {setStatus("Select text to copy");}
    setTimeout(()=>setStatus("Copy"),2000);
  }
  return <div className="reply-block">
    <div className="reply-text">
      <Markdown skipHtml allowedElements={["p","strong","em","ol","ul","li","br","a","blockquote","code","pre","h1","h2","h3","h4","hr","h5","h6"]} components={{
        a:({href,children})=>href&&/^(https?:\/\/|mailto:)/i.test(href)?<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>:<span>{children}</span>
      }}>{formatReply(text)}</Markdown>
    </div>
    <button className="reply-copy" type="button" aria-live="polite" onClick={copy}>
      <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M5 16H4a2 2 0 0 1-2-2V5a3 3 0 0 1 3-3h9a2 2 0 0 1 2 2v1"/></svg>{status}
    </button>
  </div>;
});
