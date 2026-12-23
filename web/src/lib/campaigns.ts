export type CampaignStatus = "draft" | "active" | "paused" | "completed";
export type Campaign = {
  id:number; name:string; goal:string; status:CampaignStatus; created_at:string; updated_at:string;
  steps:number; recipients:number; active_members:number; finished:number;
  replies:number; meetings:number; wins:number; losses:number; contacted:number; sent:number; due:number;
};
export type SequenceStep = {id?:number;position?:number;delay_days:number;subject:string;body:string};
export type Template = {id:number;name:string;subject:string;body:string;updated_at:string};
export type Recipient = {
  id:number;lead_id:number;name:string;company:string|null;city:string|null;stage:string;
  status:"active"|"completed"|"stopped";outcome:string;enrolled_on:string;
  task_id:number|null;due_on:string|null;task_status:string|null;position:number|null;draft_id:number|null;sent:number;
};
export type CampaignTask = {
  id:number;status:string;due_on:string;finished_at:string|null;position:number;lead_id:number;
  name:string;company:string|null;draft_id:number|null;
};
export type CampaignDetail = {
  campaign:Campaign;steps:SequenceStep[];members:Recipient[];tasks:CampaignTask[];series:{day:string;sent:number}[];
};
export type PlanItem = {
  key:string;kind:"campaign"|"lead";title:string;due_on:string;lead_id:number;
  id?:number;campaign_id?:number;campaign_name?:string;position?:number;draft_id?:number|null;stage?:string;
};
export type DailyPlan = {date:string;items:PlanItem[];guidance:string|null;generated_at:string|null;attempts:number};
export function todayISO(){
  const d=new Date();
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
export function shortDay(d:string){
  return new Intl.DateTimeFormat("en",{month:"short",day:"numeric",year:"numeric"}).format(new Date(d.slice(0,10)+"T00:00:00"));
}
export const VARIABLES=["name","company","industry","city","business","offer","sender"];
export const firstStep:SequenceStep = {
  delay_days:0,subject:"A quick introduction for {{company}}",
  body:"Hi {{name}},\n\nI wanted to introduce {{business}} and share how we can help with {{offer}}. Would you be open to a brief conversation?\n\nBest,\n{{sender}}"
};
export const followupStep:SequenceStep = {
  delay_days:3,subject:"Following up — {{company}}",
  body:"Hi {{name}},\n\nI wanted to check whether {{offer}} might be relevant to your team. If so, I'd be happy to share more.\n\nBest,\n{{sender}}"
};
