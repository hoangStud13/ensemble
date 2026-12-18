import type { CustomerContact, CustomerMessage } from "../lib/types";
import profile from "./bistro-wien/kundenprofil.md?raw";

export type Channel = "Slack" | "Teams" | "Outlook";

export interface ConversationEntry {
  from: string;
  when: string;
  text: string;
  platform?: Channel;
  source?: string;
}

export interface Decision {
  id: string;
  title: string;
  date: string;
  closed: boolean;
  summary: string;
  messages: ConversationEntry[];
  impact?: string;
  extra?: string;
  draft?: string;
}

export interface Offer {
  id: string;
  name: string;
  title: string;
  date?: string;
  accepted?: boolean;
  lines?: { label: string; days: number; amount: number }[];
  description: string;
}

interface CustomerDemo {
  industry: string;
  address: string;
  website: string;
  phone: string;
  contacts: CustomerContact[];
  manager: CustomerContact;
  offers: Offer[];
  decisions: Decision[];
}

// The fixture is shared by the demo seed and existing projects stored in the browser.
export const bistro: CustomerDemo = JSON.parse(profile.split("```json")[1].split("```")[0]);

/** Demo messages with a PM draft. Answered ones were checked and sent by `reviewer` (the demo colleague). */
export function demoMessages(reviewer: string): CustomerMessage[] {
  return bistro.decisions.filter((d) => d.draft).map((d) => {
    const at = Date.parse(d.date);
    return {
      id: d.id,
      at,
      from: d.messages[0].from,
      text: d.messages[0].text,
      impact: d.impact,
      draft: d.draft,
      ...(d.closed && { review: { by: reviewer, at }, sentAt: at, sentBy: reviewer }),
    };
  });
}
