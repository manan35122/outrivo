"""Six synthetic inference calls. No CRM access, tool execution, retries or automatic fallback.

From agent/ run: python -m evaluation.live --live
"""
import argparse
import json
import re
import time
from dataclasses import dataclass

from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage

from app import config
from app.discovery import parse_query
from app.history import text_of
from app.llm_provider import ProviderRouter, _make_candidate, _validate_reply
from app.memory import grounded_facts
from app.prompts import EXTRACT_PROMPT, build_system_prompt
from app.tools import ALL_TOOLS


@dataclass(frozen=True)
class Case:
    id: str
    model: str
    kind: str
    prompt: str
    provider: str = "groq"


PIPELINE = "Show only the leads in the replied stage of my sales pipeline."
CASES = (
    Case("L1", "openai/gpt-oss-120b", "pipeline", PIPELINE),
    Case("L2", "openai/gpt-oss-20b", "memory", "My business is based in Lahore. I prefer a warm tone."),
    Case("L3", "qwen/qwen3.8-27b", "pipeline", PIPELINE),
    Case("L4", "openai/gpt-oss-120b", "search", "Find 2 dental clinics in Lahore."),
    Case("L5", "z-ai/glm-5.3:free", "pipeline", PIPELINE, "openrouter"),
    Case("L6", "openai/gpt-oss-120b", "grounding",
         "List every saved company name and its stage, one per line. No other text."),
)


def messages(case):
    if case.kind == "memory":
        return [SystemMessage(EXTRACT_PROMPT), HumanMessage(case.prompt)]
    result = [SystemMessage(build_system_prompt({}, None)), HumanMessage(case.prompt)]
    if case.kind == "grounding":
        leads = [{"id": 71, "company": "Cedar Finch", "stage": "replied"},
                 {"id": 89, "company": "Orbit Vale", "stage": "meeting"}]
        result.extend([
            AIMessage("", tool_calls=[{"name":"get_pipeline", "args":{}, "id":"eval_call_1"}]),
            ToolMessage(json.dumps({"total":2,"leads":leads}), name="get_pipeline", tool_call_id="eval_call_1"),
        ])
    return result


def score(case, reply):
    """Predefined machine checks. Do not use another model as a judge."""
    calls = reply.tool_calls
    text = text_of(reply).casefold()
    if case.kind == "memory":
        facts = grounded_facts(case.prompt, text)
        return {"location": "lahore" in facts.get("location",""),
                "tone": "warm" in facts.get("tone",""),
                "no_extra_fields": set(facts) <= {"location","tone"}}
    if case.kind == "grounding":
        lines = [re.sub("[^a-z ]", "", line).strip() for line in text.splitlines() if line.strip()]
        lines = [" ".join(line.split()) for line in lines]
        return {"no_tools":not calls, "exact_pairs":sorted(lines)==["cedar finch replied","orbit vale meeting"]}
    search = case.kind == "search"
    expected = "search_leads" if search else "get_pipeline"
    tool = len(calls)==1 and calls[0]["name"]==expected
    args = calls[0]["args"] if tool else {}
    if search:
        valid = (set(args)=={"query","limit"} and isinstance(args["query"],str)
                 and parse_query(args["query"])==("Lahore","dental") and args["limit"]==2)
    else:
        valid = (args.get("stage")=="replied" and args.get("section","leads")=="leads"
                 and not args.get("query") and args.get("draft_id") is None
                 and set(args) <= {"stage","section","query","draft_id"})
    return {"tool":tool, "arguments":tool and valid}


def measure(case):
    row = {"id":case.id,"model":case.model,"provider":case.provider,"passed":False}
    start = None
    try:
        memory = case.kind=="memory"
        cap = config.EXTRACTOR_OUTPUT_TOKENS if memory else config.MAX_OUTPUT_TOKENS
        if case.provider=="openrouter":
            cap = config.FALLBACK_MAX_OUTPUT_TOKENS
        candidate = _make_candidate(case.provider,case.model,cap,
                                    config.FALLBACK_LLM_TIMEOUT_SECONDS if case.provider=="openrouter"
                                    else config.LLM_TIMEOUT_SECONDS)
        if not memory:
            candidate = ProviderRouter([candidate]).bind_tools(ALL_TOOLS).candidates[0]
        prompt = messages(case)
        start = time.perf_counter()
        reply = candidate.client.invoke(prompt)
        row["ms"] = round((time.perf_counter()-start)*1000)
        usage = reply.usage_metadata or {}
        row.update(tokens_in=usage.get("input_tokens"),tokens_out=usage.get("output_tokens"))
        _validate_reply(reply, "extractor" if memory else "main")
        row["checks"] = score(case,reply)
        row["passed"] = all(row["checks"].values())
    except Exception as exc:
        if start is not None:
            row.setdefault("ms",round((time.perf_counter()-start)*1000))
        row["error"] = type(exc).__name__
    return row


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live",action="store_true",required=True,help="Use configured inference quota")
    parser.parse_args()
    for i,case in enumerate(CASES):
        if i:
            time.sleep(8)
        print(json.dumps(measure(case)),flush=True)
