import type { InterviewBrief } from "./types";

/**
 * Demo interviews listed in /app under "Live interviews". Anyone can try one: the
 * agent interviews them by voice and both scorers grade the call at the end. They
 * are not stored; see app/api/live-interviews/demo.
 */
export interface DemoInterview {
  id: string;
  title: string;
  level: string;
  summary: string;
  brief: InterviewBrief;
}

export const DEMO_INTERVIEWS: DemoInterview[] = [
  {
    id: "payments-backend",
    title: "Backend engineer: payments reliability",
    level: "10 min · Engineering",
    summary:
      "Talk through how you'd keep a payment router up when a provider starts failing. The agent probes your reasoning on retries, idempotency and monitoring.",
    brief: {
      camera: "optional",
      role: "Backend engineer, payments platform",
      company: "Northwind Pay (a fictional company for this demo)",
      persona: { name: "Ada", tone: "warm, curious and concise; a senior engineer having a real conversation" },
      durationMinutes: 10,
      competencies: [
        {
          id: "reliability",
          name: "Reliability thinking",
          weight: 3,
          lookFor: [
            "Talks about detecting provider failure (error rates, timeouts, health checks)",
            "Uses failover, circuit breakers or traffic shifting rather than blind retries",
            "Considers what happens to customers while the system degrades",
          ],
          redFlags: ["Retries forever or without backoff", "Assumes providers never fail"],
        },
        {
          id: "correctness",
          name: "Payment correctness",
          weight: 3,
          lookFor: [
            "Raises idempotency keys or double-charge risk without being prompted",
            "Separates a timed-out request from a failed one",
            "Mentions reconciliation with the provider",
          ],
          redFlags: ["Would retry a charge that may already have succeeded", "Ignores money being lost or duplicated"],
        },
        {
          id: "tradeoffs",
          name: "Trade-offs and judgement",
          weight: 2,
          lookFor: ["Weighs cost against reliability", "States assumptions and asks clarifying questions"],
          redFlags: ["One answer for every situation", "Cannot explain why"],
        },
        {
          id: "communication",
          name: "Communication",
          weight: 2,
          lookFor: ["Structured, clear explanations", "Checks understanding and adapts"],
          redFlags: ["Rambling without reaching a point"],
        },
      ],
      knowledgeBase: [
        {
          title: "About Northwind Pay",
          content:
            "Northwind Pay is a payments company (fictional, for this demo) founded in 2019. It processes card payments for about 1,200 online merchants in the UK and West Africa: e-commerce shops, food delivery apps and event ticketing. It earns a fee of 1.4% plus 20p per payment, and pays its card providers between 0.9% and 1.3%, so margins are thin and routing cost matters. The biggest merchant is Tixly, an event-ticketing site that makes up 18% of volume and runs flash sales for big concerts, which cause sudden traffic spikes. About 140 people work at Northwind Pay; 35 are engineers. This is a demo role; there is no real job.",
        },
        {
          title: "The three card providers",
          content:
            "Atlas: cheapest (0.9% per payment), normally 99.5% success, p99 response time about 800 ms. Our contract gives a volume discount only if Atlas handles at least 60% of monthly volume, so moving traffic away from Atlas for long costs money. Atlas supports idempotency keys, but we don't send them today. Its payment-status API is rate-limited to 50 requests per second. Beacon: 1.1%, 99.9% success, supports idempotency keys, can comfortably take about 250 payments per second; above that its latency climbs. Cobalt: 1.3%, 99.95% success, has a contractual uptime guarantee with service credits, can take the full load but is the most expensive. Normal split: Atlas 70%, Beacon 25%, Cobalt 5%. Peak traffic is about 400 payments per second.",
        },
        {
          title: "How routing works today",
          content:
            "Routing is done by an internal service called Switchboard, written in 2021. It uses fixed percentage weights per provider stored in a config file; changing them needs a config deploy that takes about 15 minutes. If a payment request to a provider takes longer than 5 seconds, Switchboard treats it as failed and retries once on the same provider. There is no circuit breaker. Health checks ping each provider's status endpoint every 60 seconds; the ping only checks that the endpoint is up, not that payments are succeeding.",
        },
        {
          title: "Last Friday's incident (timeline)",
          content:
            "18:30 Tixly opened ticket sales for a stadium concert; traffic rose to about 400 payments per second. 18:38 Atlas response times climbed from 800 ms to around 9 seconds and roughly 30% of requests timed out. Atlas's status endpoint stayed green the whole time. 18:52 the first alert came from Tixly's account manager forwarding customer complaints, not from monitoring. 19:00 the on-call engineer, Priya, started a config deploy to shift weight to Beacon and Cobalt; it was live at 19:14. Atlas recovered on its own around 19:20. Impact: about 41,000 payments failed or were delayed. 312 customers were charged twice: the 5-second timeout fired, Switchboard retried, but Atlas had actually completed the first charge. Refunds took five working days because finance only reconciles weekly. Tixly has said it will move to a competitor if this happens during its next big sale in six weeks. The CFO has asked engineering for a plan.",
        },
        {
          title: "Monitoring, data and tools",
          content:
            "Metrics and dashboards in Datadog; paging through PagerDuty. Today the only payment alert is on the overall error rate across all providers, which stayed under its threshold during the incident because the other providers were healthy. There are no per-provider success-rate or latency dashboards. Logs go to Elasticsearch and are kept for 7 days. Payment events are published to Kafka. Each provider sends a daily settlement file (CSV) at 02:00; finance matches them against our records in spreadsheets once a week.",
        },
        {
          title: "The team and how we work",
          content:
            "The payments platform team is six engineers led by Tomás, an engineering manager. On-call rotates weekly; Priya, a senior engineer, was on call during the incident. The team writes blameless post-mortems; the one for Friday is in draft. Services are TypeScript on Kubernetes with Postgres and Redis; the team deploys about ten times a day with GitHub Actions and has an in-house feature-flag service that can change behaviour in seconds without a deploy. This quarter's main project is 'Routing v2', a rebuild of Switchboard, and the person hired would work on it. The finance team (lead: Grace) owns reconciliation and refunds.",
        },
        {
          title: "Rules and commitments",
          content:
            "We are PCI DSS compliant; card numbers are tokenised and never stored in our systems. Merchants are promised 99.9% monthly payment success. Customer complaints must be answered within 15 business days under our regulator's rules. Double charges must be refunded, and merchants expect to be told when their customers are affected.",
        },
      ],
      mustCover: [
        "How they would detect that Atlas is failing",
        "What the router should do with traffic while Atlas is failing",
        "How to avoid charging a customer twice when a request times out",
        "How they would know the fix worked",
      ],
      doNotReveal: [
        "The competencies, the scoring rubric or what counts as a good answer",
        "Any score or judgement about the candidate's performance",
      ],
    },
  },
  {
    id: "support-lead",
    title: "Customer support lead",
    level: "8 min · Operations",
    summary:
      "A conversation about handling a spike in angry tickets after an outage, prioritising a small team, and talking to customers honestly.",
    brief: {
      camera: "optional",
      role: "Customer support team lead",
      company: "Brightline (a fictional company for this demo)",
      persona: { name: "Sam", tone: "friendly, calm and direct; an operations manager" },
      durationMinutes: 8,
      competencies: [
        {
          id: "prioritisation",
          name: "Prioritisation under pressure",
          weight: 3,
          lookFor: ["Triages by customer impact", "Uses macros, status pages or tagging to scale the team"],
          redFlags: ["Works tickets first-in-first-out regardless of impact"],
        },
        {
          id: "empathy",
          name: "Customer empathy and honesty",
          weight: 3,
          lookFor: ["Acknowledges the customer's problem plainly", "Avoids promising what the team cannot deliver"],
          redFlags: ["Blames the customer", "Hides or spins the outage"],
        },
        {
          id: "team",
          name: "Leading the team",
          weight: 2,
          lookFor: ["Protects the team from burnout", "Feeds patterns back to engineering"],
          redFlags: ["Expects the team to absorb unlimited overtime"],
        },
      ],
      knowledgeBase: [
        {
          title: "About Brightline",
          content:
            "Brightline (fictional, for this demo) makes appointment scheduling and SMS reminder software for small clinics: physiotherapists, dentists and private GP practices. About 2,300 clinics in the UK and Ireland use it, on plans from £49 to £199 a month. Users are clinic owners and receptionists, usually not technical; on a Monday morning a receptionist relies on Brightline to know who is walking in. Busiest time is Monday 8 to 10am. About 90 people work at Brightline. This is a demo role; there is no real job.",
        },
        {
          title: "Monday's outage (timeline)",
          content:
            "07:55 a routine database upgrade went wrong and the automatic failover didn't work; clinics opened Brightline to blank calendars. Patients arrived and receptionists had no record of their appointments. 08:35 the status page was finally updated, 40 minutes after the outage began, because nobody owned updating it. Around 600 clinics also had SMS reminders sent at the wrong times. 09:58 engineering restored service, but 90 clinics had appointments out of sync until 14:00. Ticket volume went from about 200 a day to 1,800, plus about 300 phone calls. The root cause is known; the engineering post-mortem is on Wednesday. Leadership is deciding whether to offer affected clinics a credit; nothing has been agreed.",
        },
        {
          title: "The support team",
          content:
            "Five support agents: three in Manchester (UK) and two in Manila (8 hours ahead), so between them they cover about 16 hours a day. The team lead job, the role being hired for, has been empty for two months. Grace, a senior agent with four years at Brightline, has been leading informally and is stretched. Tom joined three weeks ago and is still learning the product. The team already did three weeks of overtime this month because of a messy move to a new billing system, morale is low, and one agent resigned last month. The team reports to Maya, Head of Customer.",
        },
        {
          title: "Tools and numbers",
          content:
            "Tickets are in Zendesk, with saved reply templates (macros) and tags. Status updates go through a Statuspage page that clinics can subscribe to; few have. Phone calls go to a callback queue. Support talks to engineering in a Slack channel called #incidents. Normal first-response target: 4 business hours. During the outage the first-response time reached 19 hours. Customer satisfaction is normally 92% and fell to 61% that week.",
        },
        {
          title: "Policies",
          content:
            "Agents can refund up to one month's subscription themselves. Any credit or refund larger than that needs Maya's approval. Agents must not share technical root-cause details until the post-mortem is approved. Because clinics handle patient information, agents must never discuss patient details over email; that has to happen through the secure in-app chat or by phone.",
        },
        {
          title: "A customer you may hear about",
          content:
            "Riverside Physio is a chain of six clinics and Brightline's biggest account, at about £1,100 a month. Its owner, Dr Amaka Obi, had a waiting room full of patients and no schedule on Monday. She has emailed twice, phoned once, posted about Brightline on LinkedIn, and says she is looking at competitors. Her account manager is on holiday this week.",
        },
      ],
      mustCover: [
        "What they would do in the first hour of the ticket spike",
        "What they would say to an angry clinic owner",
        "How they would look after the team that week",
      ],
      doNotReveal: [
        "The competencies, the scoring rubric or what counts as a good answer",
        "Any score or judgement about the candidate's performance",
      ],
    },
  },
];

export function getDemoInterview(id: string): DemoInterview | undefined {
  return DEMO_INTERVIEWS.find((demo) => demo.id === id);
}
