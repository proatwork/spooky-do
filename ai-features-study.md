# AI features in a project-management tool: what's worth building

- **Researched:** 2026-11-27
- **Question:** Which AI features in a PM tool are actually useful, as opposed to demo-ware? How should they be built on a Cloudflare-only stack (Workers, one D1 per deployment, R2, Queues/Workflows, Durable Objects only for WebSocket fan-out) with plugins, MCP and AGPL self-hosting?
- **Method:** Vendor docs, help centres, changelogs, pricing pages, shareholder letters and SEC filings for competitor features. Cloudflare and Anthropic/OpenAI docs for the implementation side. Hacker News, engineering blogs, surveys and arXiv papers for evidence of real use. Three parallel read-only sub-agents covered (a) Linear, GitHub, Plane, Height and Shortcut, (b) Atlassian, Asana, ClickUp, Notion, monday and Basecamp, and (c) usage evidence. I spot-checked their headline claims against the source pages: the Linear Triage Intelligence docs, the Rovo credits page, Toub's dotnet/runtime numbers and the Stack Overflow 2025 AI survey. I fetched all Cloudflare and model-pricing figures myself.
- **Labels:**
  - **SECONDARY** marks discussion or press coverage rather than the source that owns the fact.
  - **SNIPPET** means a sub-agent saw the claim only in a search-result summary of that URL, because the page blocked fetching. Treat it as unverified.
  - **UNVERIFIED** means no primary page was opened.
  - **Inference** and **Opinion** mark my own reasoning.
  - Prices are list prices on the research date. Vendors change them often: four of the vendors below changed AI pricing in the last six months.

## TL;DR

**The honest answer to "what AI features would be useful":** fewer than the vendors ship. Hard usage evidence exists only where the output is measurable: coding agents working on well-scoped issues have published merge rates. Everything else (triage, labels, breakdown, summaries) ships with **no published accept rates from any vendor**. The loudest user signal in the whole space is people asking to **turn AI off** ([GitHub #159749](https://github.com/orgs/community/discussions/159749), about 1.8k votes; [Rovo has no per-user opt-out](https://support.atlassian.com/organization-administration/docs/deactivate-ai-in-apps)). On the [Stack Overflow 2025 survey](https://survey.stackoverflow.co/2025/ai), **69.2% of developers don't plan to use AI for project planning**. Build a small set of quiet, cheap, reviewable features. Make the data and API excellent for external agents. Ship with AI off by default.

**Ranked shortlist (build these):**

1. **A first-class MCP server and agent-friendly API, including semantic search as a tool.** It's the cheapest feature (zero inference cost to you) and has the best-evidenced pull.
   - Atlassian's MCP server has 2M+ MAU and 15M+ calls a day, up 8x since March ([Q1 FY27 letter](https://www.atlassian.com/blog/company-news/shareholder-letter-q1fy27)).
   - Practitioners say chatting with the tracker through an external LLM is "the first AI use that clearly saved time" ([HN, SECONDARY](https://news.ycombinator.com/item?id=48321999)).
2. **Semantic search, with similar/duplicate detection as you type a new task.** It's cheap (embeddings cost fractions of a cent), low-risk (it only shows links), and every serious competitor ships it ([Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [Linear](https://linear.app/docs/triage-intelligence), [Plane](https://docs.plane.so/ai/plane-ai)). Atlassian keeps Rovo Search in its free credit tier ([Rovo credits](https://support.atlassian.com/rovo/docs/rovo-usage-limits/)). It needs core support, not a plugin.
3. **Agents as assignees: delegation plumbing plus a GitHub coding-agent bridge.** This is the only category with real outcome data.
   - dotnet/runtime: 67.9% of Copilot agent PRs merged, and 86.2% when a human pushed commits to the branch ([Toub](https://devblogs.microsoft.com/dotnet/ten-months-with-cca-in-dotnet-runtime/)).
   - Don't build a coding agent. Make agents first-class actors, as [Linear](https://linear.app/docs/agents-in-linear) does.
4. **Triage suggestions (team, assignee, labels, priority) stored as reviewable suggestions, with per-property show / auto-apply / hide.** This is table stakes ([Linear](https://linear.app/docs/triage-intelligence), [Plane label prediction](https://docs.plane.so/ai/plane-ai), [Jira suggested fields](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/)).
   - Value is unproven: no vendor publishes accept rates.
   - So you measure it. That's a differentiator.
5. **Catch-up summaries: the task thread, plus drafted weekly project updates.** Everyone ships them ([Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [Linear](https://linear.app/changelog/2026-06-18-agent-assisted-project-updates), [Asana](https://asana.com/product/ai/ai-teammates)). They're cheap, read-only, and useful for anyone who's been away. Cite comment IDs to keep hallucination checkable.
6. **Capture: turn a pasted Slack thread, email, meeting notes or a one-line epic into draft tasks/subtasks you approve.**
   - Linear says its agent "typically gets it right" for email-to-issue ([Linear](https://linear.app/now/how-we-use-linear-agent-at-linear)).
   - GitHub ships the same thing ([docs](https://docs.github.com/en/copilot/how-tos/copilot-on-github/copilot-for-github-tasks/use-copilot-to-create-or-update-issues)).
   - Drafts only, never auto-created.

**Don't build:**
- story-point or estimate prediction
- LLM "risk of slippage" scores
- autonomous backlog pruning or auto-close
- unsolicited AI-written issues and comments
- a natural-language rule builder (until you have a rule engine)
- natural-language charts and reporting
- your own coding agent
- an AI-rewrite button in every text box

Reasons are in [section 5](#5-what-not-to-build).

**Implementation in one paragraph:**
- **Core owns** one model-provider interface (off / Workers AI / BYO key through AI Gateway), embeddings, the search index, a `suggestion` object, agent actors, spend caps and kill switches.
- **Plugins own** the per-feature prompts and call the core's AI endpoint with a scoped token, so the admin's off switch and budget apply everywhere.
- **Search index:** Vectorize, treated as a derived index that can be rebuilt from D1. D1 cannot do vector search.
- **Agent loops:** Workflows with `waitForEvent` for human approval. **Not** the Agents SDK, because that SDK is built on Durable Objects, which breaks your DO rule.
- **Cost:** a 25-person workspace costs roughly **$5–10 a month on cheap models, or about $170 on Sonnet-class without prompt caching** (less with caching) ([section 4.5](#45-cost-estimates)).
- **Privacy:** AI is **off by default**.

## 1. What shipped competitors actually offer

Plan names and prices come from each vendor's pricing page on 2026-11-27.

| Vendor | Feature | What it does | Plan / price | Source |
|---|---|---|---|---|
| **Linear** | Triage Intelligence (renamed from "Product Intelligence") | LLM suggestions for team, project, assignee and labels, plus semantic duplicate and related issues for issues entering Triage. Shows its reasoning. Per team and per property you can show, auto-apply or hide suggestions. Takes 1–4 minutes per issue. | Business ($16/user/mo) and Enterprise. Lower plans get "faster but less thorough search-based suggestions". | [docs](https://linear.app/docs/triage-intelligence), [preview 2025-08-14](https://linear.app/changelog/2025-08-14-product-intelligence-technology-preview), [pricing](https://linear.app/pricing) |
| Linear | Linear for Agents / Agent platform | Agents are app users you can assign, @mention and add to teams. They're not billable seats. The Interaction SDK keeps a human as primary assignee and gives the agent working / waiting / errored / completed status. | All plans | [changelog 2025-05-20](https://linear.app/changelog/2025-05-20-linear-for-agents), [docs](https://linear.app/docs/agents-in-linear), [SDK (search only)](https://linear.app/changelog/2025-07-30-agent-interaction-guidelines-and-sdk) |
| Linear | Agent directory | 41 third-party agents, including Codex, Cursor, GitHub Copilot, Devin, Sentry and Factory. | n/a | [integrations](https://linear.app/integrations/agents) |
| Linear | Linear Agent (native) | Chat via ⌘J, Slack or Teams. Searches issues, docs and code; creates and updates issues; summarizes. Has saved "skills" and MCP connectors. On by default. | All plans. Launched as a free beta; usage-based pricing for heavy compute. | [launch 2026-03-24](https://linear.app/changelog/2026-03-24-introducing-linear-agent), [docs](https://linear.app/docs/linear-agent) |
| Linear | Coding sessions and Loops | The Agent writes code in a cloud sandbox and opens a PR, using "harnesses such as Claude Code and Codex". Loops are scheduled or event-triggered agent runs at about $0.07–$0.20 per run. | All plans, paid with prepaid AI credits (provider rates, no markup, plus sandbox time). BYO key since 2026-11-12. | [blog](https://linear.app/now/coding-sessions-for-linear-agent), [AI credits](https://linear.app/docs/ai-credits), [BYOK](https://linear.app/changelog/2026-11-12-bring-your-own-key) |
| Linear | Agent-drafted project updates | Drafts project and initiative updates from recent changes and Slack. | Tier not stated | [changelog 2026-06-18](https://linear.app/changelog/2026-06-18-agent-assisted-project-updates) |
| Linear | Asks / Asks Agent | Slack, email and form requests become Triage issues. The Asks docs don't mention AI; the Asks Agent (2026-05-21) creates issues from Slack. | Business+; web forms on Enterprise | [docs](https://linear.app/docs/linear-asks), [changelog p2](https://linear.app/changelog/page/2) |
| Linear | MCP server | `mcp.linear.app/mcp` with a read-only variant, OAuth 2.1 or API key. | All plans | [docs](https://linear.app/docs/mcp) |
| **Atlassian** | Rovo (Search, Chat, Agents, Studio) | Workspace search and chat, prebuilt and custom agents. Automatically on for paid plans. | Standard/Premium/Enterprise. 25/70/150 credits per user per month (pooled), then $0.01 per credit, **pay-as-you-go from 2026-12-03**. Chat messages and basic agent events cost 10 credits each. **Rovo Search is free.** | [Rovo credits](https://support.atlassian.com/rovo/docs/rovo-usage-limits/) |
| Atlassian | Jira AI features | Create child work items (AI work breakdown); summarize a work item or its comments; natural language → JQL plus a JQL fixer; describe-your-rule automation; link similar items; **duplicate detection before you hit Create**; suggested fields on create; improve description; work item from Slack/Teams; NL formulas (beta). | Standard and up | [Jira AI features](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [work breakdown GA](https://community.atlassian.com/forums/Atlassian-AI-Rovo-articles/AI-Work-Breakdown-Is-Generally-Available/ba-p/2909859) |
| Atlassian | Rovo Dev | CLI plus AI code review. $20/dev/mo with 2,000 credits. **"Reaching end of life as a standalone product"**; folding into Jira. | Paid add-on | [pricing](https://www.atlassian.com/software/rovo-dev/pricing) |
| **Asana** | AI Studio | No-code builder: trigger → plain-language instructions → runs that classify, route, flag risks or report. | Starter+: 50K / 75K / 200K credits per account per month (Starter / Advanced / Enterprise). Plus tier from $1,620/yr ([forum](https://forum.asana.com/t/introducing-ai-studio-plus-for-direct-purchase/1085642)). | [AI Studio](https://asana.com/product/ai/ai-studio), [pricing.md](https://asana.com/pricing.md) |
| Asana | AI Teammates | 30+ prebuilt role agents ("Project Manager", "Insights Analyst"), across 10+ connected apps. | Starter+: 5 requests per user per month, capped at 50 per account; $0.50–$0.60 per extra request. | [AI Teammates](https://asana.com/product/ai/ai-teammates), [pricing.md](https://asana.com/pricing.md) |
| Asana | Smart status, summaries, fields | Drafted status updates, comment → action items, auto-filled fields. | SNIPPET | [help](https://help.asana.com/s/article/asana-ai-features-and-admin-controls) |
| **ClickUp** | Brain (Knowledge Manager, Project Manager, Writer) | Q&A over docs and tasks; progress reports, standups and updates; drafting. | Business $17: unlimited standard models (fair use) plus 1,500 credits. Core $9: trial only. Max $100: 10K credits, unlimited AI fields and Autopilot. Credit top-up $10 per 10K. ClickUp's own pages contradict each other on Brain² and Brain MAX tiers. | [pricing](https://clickup.com/pricing), [launch 2024-01-29](https://clickup.com/blog/clickup-brain/), [/brain](https://clickup.com/brain) |
| ClickUp | AI StandUp, Autopilot/Super Agents | Generated standups (public tasks only); trigger-based agents. Most prebuilt Autopilot Agents were deprecated in Dec 2025 (SNIPPET). | Credits | [StandUp help (SNIPPET)](https://help.clickup.com/hc/en-us/articles/20011540694551-Automate-StandUps-with-Brain-AI), [Autopilot help (SNIPPET)](https://help.clickup.com/hc/en-us/articles/37045015737111-What-are-Autopilot-Agents) |
| **Notion** | AI Q&A / Enterprise Search, Meeting Notes, Research | Q&A across Notion and its connectors; meeting transcription and notes. | Business/Enterprise. "Unlimited" from 2025-05-13 **until 2026-11-02**; now 1,500 Standard + 500 Select credits per seat per month. | [release 2025-05-13](https://www.notion.com/releases/2025-05-13), [credits change](https://www.notion.com/blog/notion-ai-more-for-less) |
| Notion | Custom Agents | Autonomous agents on triggers or schedules across Notion, Slack, Mail, Calendar, Linear and MCP. "Over 21,000 agents" built in early testing. | Business/Enterprise, billed in credits since 2026-05-03 | [blog](https://www.notion.com/blog/introducing-custom-agents) |
| Notion | AI Autofill | Basic mode fills summary, tags and translation from a row's own content, using no credits. An agent-based mode also exists. | Business/Enterprise (SNIPPET) | [help](https://www.notion.com/help/autofill) |
| **monday.com** | Sidekick, AI blocks/columns, notetaker, workflow builder, Vibe (app builder), agents | Assistant, AI columns, meeting notes, prompt → board. | Basic €9 / Standard €12 / Pro €19 per seat include 1,000 / 2,000 / 3,000 credits. AI block = 8 credits; Sidekick 10–30 per message; agents 10–50 per task; notetaker 120 per hour. Formula builder and prompt-to-board are free. | [pricing](https://monday.com/pricing), [credits](https://monday.com/blog/ai-agents/monday-ai-credits/) |
| monday.com | Agent Factory | Separate agent product: Free (1 agent), $49/mo, $299/mo. | Separate | [pricing](https://monday.com/w/agentfactory/pricing) |
| **Plane** | Plane AI (Ask / Build / Autopilot), duplicate detection (vector, top 5 at create), label prediction (~1.5s after you stop typing), editor AI, charts, MCP connectors, Plane Agents | Ask is read-only Q&A. Build proposes action cards you confirm. Autopilot executes without review. | Pro ($6–8/user) with 500 credits per seat; Business 1,000; AI blocks are Business-only; "Cloud only" credits. Self-hosted Commercial Edition takes BYO OpenAI/Anthropic/Bedrock/OpenAI-compatible keys and **requires OpenSearch 2.19+ and a dedicated Postgres**. | [docs](https://docs.plane.so/ai/plane-ai), [pricing](https://plane.so/pricing), [self-host config](https://developers.plane.so/self-hosting/govern/plane-ai/configure-plane-ai), [Agents 2026-09-30](https://plane.so/changelog/2026-09-30-plane-agents-propel-new-ai-models) |
| Plane | Community Edition | **Inference:** no Plane AI. The CE is "at par with the Free tier" ([editions](https://developers.plane.so/self-hosting/editions-and-versions)), and the AI config page is Commercial-Edition only. That is your opening as an AGPL competitor. | n/a | [editions](https://developers.plane.so/self-hosting/editions-and-versions) |
| **GitHub** | Copilot cloud agent (formerly "coding agent") | Assign an issue to Copilot. It works in a sandbox or in Actions (59-minute cap) and opens a PR for review. Ignores issue comments added after assignment. Claude and Codex can be picked as agents. | All paid Copilot plans (Pro $10 … Enterprise $39). Billed in token-based AI Credits since 2026-06-01. | [launch 2025-05-19](https://github.blog/changelog/2025-05-19-github-copilot-coding-agent-in-public-preview/), [rename 2026-04-01](https://github.blog/changelog/2026-04-01-research-plan-and-code-with-copilot-cloud-agent/), [kick off a task](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/kick-off-a-task), [billing](https://github.blog/news-insights/company-news/github-copilot-is-moving-to-usage-based-billing/) |
| GitHub | Create issues with Copilot | Natural language or screenshot → issues that follow your templates; splits a prompt into several issues and sub-issues. Still in public preview. | Plan not stated | [docs](https://docs.github.com/en/copilot/how-tos/copilot-on-github/copilot-for-github-tasks/use-copilot-to-create-or-update-issues) |
| **Height** | "Autonomous PM" | Auto-updating specs, project checkup, auto team routing, dependency detection, standup drafts, bug triage, autofill, dedup, **close stale tasks**. All on every plan. | Basic: free up to 10 members, then $8 per extra member. Core $15 and Business $24 per member per month. | [archived /autonomous](http://web.archive.org/web/20250106082547/https://height.app/autonomous), [archived pricing](http://web.archive.org/web/20250115063455/https://www.height.app/pricing) |
| Height | **Shut down** | "We've made the difficult decision to discontinue operations… final day of service being September 24th, 2025." **No reason given.** Don't read it as "AI killed Height"; the notice says nothing of the kind. | n/a | [archived notice 2025-03-27](http://web.archive.org/web/20250327110001/https://height.app/), [AlternativeTo (SECONDARY)](https://alternativeto.net/news/2025/3/height-project-management-tool-to-shut-down-by-september-2025/) |
| **Shortcut** | Korey | An "AI product manager" agent: Slack or voice → stories with acceptance criteria, status answers, release notes, hand-off to coding agents. | **Sold separately:** $99 or $499 per org per month | [launch 2025-09-30](https://www.shortcut.com/blog/introducing-korey-shortcuts-ai-product-manager/), [korey.ai pricing](https://korey.ai/pricing) |
| **Basecamp** | None, on purpose | "Our products don't include built-in AI features that process your content." Customers bring their own agents, which act with the user's own permissions. | n/a | [37signals privacy](https://37signals.com/policies/privacy) |

**Patterns worth noticing:**
- **Everyone bundled AI in 2025 and metered it in 2026.** Notion ended "unlimited" ([blog](https://www.notion.com/blog/notion-ai-more-for-less)). Atlassian starts pay-as-you-go on 2026-12-03 ([credits](https://support.atlassian.com/rovo/docs/rovo-usage-limits/)). GitHub moved to AI Credits ([billing](https://github.blog/news-insights/company-news/github-copilot-is-moving-to-usage-based-billing/)). Asana flags "consumption-based billing" as a risk factor in its [8-K](https://www.sec.gov/Archives/edgar/data/1477720/000147772026000058/asana8-kex991q2fy27.htm).
- **Opinion:** the features that stay free or cheap through repackaging sit close to the existing workflow: search, autofill, JQL/formula helpers, summaries. Chat and agents are what gets metered, because they're expensive and their value is uncertain.
- **Convergence on "agents as assignees, human stays accountable":** [Linear SDK](https://linear.app/docs/agents-in-linear), [GitHub](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/kick-off-a-task), [Plane Agents](https://plane.so/changelog/2026-09-30-plane-agents-propel-new-ai-models), [Shortcut Korey](https://www.shortcut.com/blog/introducing-korey-shortcuts-ai-product-manager/).
- **Suggest, don't act:** Linear's triage post says "automation will come gradually and with control" ([Linear](https://linear.app/now/how-we-built-triage-intelligence)). Jira's work breakdown creates only the children you accept ([Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/)).

## 2. Evidence: useful or gimmick?

### 2.1 Vendor adoption numbers measure bundling, not value

- **Atlassian:**
  - 3.5M+ MAU of AI capabilities in Q1 FY26, with Rovo Search serving 3M+ users ([letter](https://www.atlassian.com/blog/announcements/shareholder-letter-q1fy26)).
  - By Q1 FY27 the AI MAU figure was gone, replaced by "Rovo Agents users up 2x in six months" and MCP at 2M+ MAU ([letter](https://www.atlassian.com/blog/company-news/shareholder-letter-q1fy27)).
  - **Opinion:** an MAU count for a feature that's on by default, with no per-user opt-out ([Atlassian](https://support.atlassian.com/organization-administration/docs/deactivate-ai-in-apps)), is close to meaningless. MCP growing 8x is the interesting number, because those users chose it.
  - Atlassian's own AI Collaboration Report: **96% of leaders say AI hasn't delivered meaningful ROI** ([Atlassian](https://www.atlassian.com/blog/cxo-ai-collaboration-report-2025)).
- **monday:** "AI ARR reached $36 million in Q3" and agents passed 6M interactions ([IR](https://ir.monday.com/news-and-events/news-releases/news-details/2026/monday-com-Announces-Third-Quarter-2026-Results-new/default.aspx)).
- **Notion:** more than 50% of ARR comes from "AI-enabled customers" ([Notion](https://www.notion.com/blog/everyone-wants-ai-that-isnt-enough)). That measures packaging, not usage.
- **Asana:** the 8-K discloses no AI ARR ([SEC](https://www.sec.gov/Archives/edgar/data/1477720/000147772026000058/asana8-kex991q2fy27.htm)). "AI drove ~25% of net new ARR" appears in a call transcript only: UNVERIFIED.
- **Nobody publishes accept or precision rates** for triage, labels, breakdown or summaries. Linear's posts on building Triage Intelligence and similar-issue detection give no accuracy numbers ([triage](https://linear.app/now/how-we-built-triage-intelligence), [similar issues](https://linear.app/now/using-ai-to-detect-similar-issues)). **Inference:** if the numbers were flattering, they'd be on the marketing page.

### 2.2 Where there is real outcome data: coding agents on scoped issues

- **dotnet/runtime, 10 months of the Copilot coding agent** ([Toub, Microsoft, 2026-03-23](https://devblogs.microsoft.com/dotnet/ten-months-with-cca-in-dotnet-runtime/)), all verified:
  - 878 PRs, 535 merged, so a 67.9% success rate, against 84.9% for human PRs.
  - **86.2% with human commits on the branch, 55.1% without.**
  - 16.5 review comments per merged PR against 12.4 for humans. Revert rate 0.6% against 0.8%.
  - By category (sub-agent figures): cleanup 84.7%, tests 75.6%, features 64.5%, perf 54.5%.
  - Caveat: the tasks were chosen for the agent.
- **Linear's own team:** about 700 agent-merged PRs in a month ([Linear](https://linear.app/now/coding-sessions-for-linear-agent)). The auto-fix agent "lands the correct fix about a third of the time" on failing tasks, and an early "first pass on all incoming bugs" "didn't work very well" ([Linear](https://linear.app/now/linear-agent-bug-fix)).
- **GitHub Octoverse 2026** says agents started more than 40% of PRs in September. UNVERIFIED: only press coverage, which returned 403 ([VSM](https://visualstudiomagazine.com/articles/2026/10/29/github-octoverse-agents-started-more-than-40-percent-of-september-pull-requests.aspx)), and the definition of "started" is vendor-chosen.
- **Counterweight:** in the METR RCT, experienced OSS developers were 19% slower with AI while believing they were 20% faster ([arXiv](https://arxiv.org/abs/2507.09089)). That study is about IDE use, but it's a reason to distrust self-reported gains.
- **Takeaway:** agents work for well-specified, mechanical tasks, and reviewer time is the bottleneck. The PM tool's job is to make tasks well-specified and to route agent output to human review. Running the agent is someone else's job.

### 2.3 Practitioner sentiment (SECONDARY)

- **Rovo:**
  - "Rovo is usually the only way to make any sense of tickets" (positive).
  - "Retrieved a version of the page from two weeks ago and summarised that", "couldn't… write a well-formed JQL query", and "more aggressive and useless than Microsoft putting 'Copilot' everywhere" (negative).
  - [HN 49185983](https://news.ycombinator.com/item?id=49185983), [comment](https://news.ycombinator.com/item?id=49187027)
- **"What useful AI tools do you use every day?":** no one names Linear, Asana, ClickUp or GitHub Issues AI. Notion AI Q&A over one's own docs and Granola meeting notes do get named ([HN 44373724](https://news.ycombinator.com/item?id=44373724)).
- **"Triage intelligence" returns zero hits on HN Algolia** ([search](https://hn.algolia.com/?q=%22triage%20intelligence%22); sub-agent result, not re-run). Nobody is complaining about it, and nobody is praising it either.
- **ClickUp's own feedback board:** "the AI just plain doesnt work… focus on your core product" ([ClickUp feedback](https://feedback.clickup.com/ai-super-agents/p/clickup-ai-not-ready-and-souring-entire-platform)). It has few votes, so it's anecdote.
- **Opt-out demand is the strongest signal of all:**
  - GitHub #159749, "Allow us to block Copilot-generated issues (and PRs)", has about 1,838 votes ([GitHub](https://github.com/orgs/community/discussions/159749)); The Register called it the year's most-upvoted discussion ([SECONDARY](https://www.theregister.com/2025/09/05/github_copilot_complaints/)).
  - GitHub pulled Copilot "tips" from about 11k PRs after backlash ([The Register, SECONDARY](https://www.theregister.com/2026/03/30/github_copilot_ads_pull_requests)).
  - Atlassian users trade CSS to hide Rovo buttons ([community](https://community.atlassian.com/forums/Jira-questions/Allow-individual-users-to-disable-hide-Rovo-AI-features-without/qaq-p/3264399)).
- **Security is the other big theme:** Notion AI data exfiltration through prompt injection ([HN](https://news.ycombinator.com/item?id=46531565), [HN](https://news.ycombinator.com/item?id=45303966)), and a Rovo exfiltration thread ([HN](https://news.ycombinator.com/item?id=49185983)).

### 2.4 Surveys and research

- **[Stack Overflow 2025](https://survey.stackoverflow.co/2025/ai)** (verified):
  - 69.2% don't plan to use AI for project planning.
  - 14.1% use agents daily and 9% weekly; 37.9% have no plans to.
  - Trust in accuracy: 3.1% highly trust, 19.6% highly distrust.
  - 66% are frustrated by answers that are "almost right, but not quite".
- **Gartner forecast:** more than 40% of agentic AI projects will be cancelled by end-2027, and only about 130 vendors are "genuinely agentic" ([Gartner](https://www.gartner.com/en/newsroom/press-releases/2025-06-25-gartner-predicts-over-40-percent-of-agentic-ai-projects-will-be-canceled-by-end-of-2027)).
- **Estimation:**
  - The Deep-SE replication beat a median-of-past-stories baseline in **8 of 42** cases ([Tawosi et al.](https://arxiv.org/abs/2201.05401)).
  - GPT2SP was "not more effective than much simpler baselines" ([arXiv](https://arxiv.org/pdf/2209.00437)).
  - Newer zero-shot LLM results beat those deep models but don't report against the median baseline ([arXiv](https://arxiv.org/abs/2603.06276)).
- **Duplicates:** the state of the art is **classic retrieval plus an LLM on top** (CUPID, [arXiv](https://arxiv.org/abs/2308.10022)). That's exactly the Vectorize + LLM-rerank shape below.
- **Labels:**
  - Fine-tuned GPT-3.5 reached 82.8% macro-F1 against 59% for a fine-tuned 8B model ([arXiv](https://arxiv.org/html/2506.00128v1)).
  - On NASA data, small fine-tuned encoders beat zero-shot LLMs ([NASA](https://ntrs.nasa.gov/api/citations/20260002137/downloads/Issue%20Classification%20with%20LLMs.pdf)).
  - Mozilla's pre-LLM BugBug had component precision above 80% and auto-assigned only above 60% confidence ([Mozilla](https://hacks.mozilla.org/2019/04/teaching-machines-to-triage-firefox-bugs/)).
  - **Routing worked before LLMs. Confidence thresholds matter more than the model.**
- **Linear's model lesson:** small models (GPT-4o mini, Gemini 2.0 Flash) "faltered when context-sensitive, nuanced decision-making was required", so Linear moved to larger models ([Linear](https://linear.app/now/how-we-built-triage-intelligence)). That matters for the "use the cheapest Workers AI model" plan.
- **Summaries:** GPT-4 Turbo caught only about 72% of hallucinations in meeting summaries ([arXiv](https://arxiv.org/html/2407.11919v1)). I found no clean production hallucination rate for meeting-to-task tools, so I'm not quoting one.

## 3. Feature categories rated

**Columns:**
- **Value:** evidence-backed usefulness. H/M/L, with evidence.
- **Build cost:** on this stack. S/M/L.
- **Fit:** P = plugin can do it today; C = needs core support; P+C = plugin logic on core primitives.
- **Risk:** hallucination, cost, privacy, prompt injection.

| Category | Value | Build cost | Fit | Risk | Verdict |
|---|---|---|---|---|---|
| **MCP / agent-grade API** | **H**. Atlassian MCP at 2M MAU and 15M calls/day ([letter](https://www.atlassian.com/blog/company-news/shareholder-letter-q1fy27)). HN "first AI use that saved time" ([HN](https://news.ycombinator.com/item?id=48321999)). Basecamp's BYO-agent stance ([37signals](https://37signals.com/policies/privacy)). | S (exists) | C | Low; the user's own model pays | **v1**. Add semantic search, bulk ops and a read-only mode as tools. |
| **Semantic search + similar/duplicate at create** | **H/M**. Shipped by [Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [Linear](https://linear.app/docs/triage-intelligence) and [Plane](https://docs.plane.so/ai/plane-ai); Rovo Search kept free ([credits](https://support.atlassian.com/rovo/docs/rovo-usage-limits/)); retrieval-first is the research SOTA ([CUPID](https://arxiv.org/abs/2308.10022)). No precision numbers. | M | **C**. Plugins only see after-events, so they can't show duplicates in the composer. | Low. It only links; it never merges. | **v1** |
| **Triage: auto-label / team / assignee / priority** | **M**. Table stakes ([Linear](https://linear.app/docs/triage-intelligence), [Plane](https://docs.plane.so/ai/plane-ai), [Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/)); demand is real (60% of maintainers want triage help, [GitHub](https://github.blog/open-source/maintainers/how-github-models-can-help-open-source-maintainers-focus-on-what-matters/)); no accept rates anywhere; small models struggle ([Linear](https://linear.app/now/how-we-built-triage-intelligence)). | M | P+C (needs core `suggestion` object) | Wrong routing is annoying but reversible. Prompt injection from external issue text. | **v1**, as suggestions with per-property auto-apply and accept-rate telemetry |
| **Summaries: thread catch-up, project update draft, weekly digest** | **M**. Universal ([Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [Linear](https://linear.app/changelog/2026-06-18-agent-assisted-project-updates), [ClickUp](https://clickup.com/blog/clickup-brain/), [Asana](https://help.asana.com/s/article/asana-ai-features-and-admin-controls)). HN is mixed ("summaries don't make tickets get done faster", [HN](https://news.ycombinator.com/item?id=45782880)). Stale-source failures ([HN](https://news.ycombinator.com/item?id=49185983)). | S | P (cron + read API + post as draft) | Hallucination; mitigate with comment-ID citations. Cost grows with project size. | **v1** for thread and project-update draft; digest by email **later** |
| **NL capture (Slack/email/notes → draft tasks)** | **M**. Linear "typically gets it right" ([Linear](https://linear.app/now/how-we-use-linear-agent-at-linear)), [GitHub](https://docs.github.com/en/copilot/how-tos/copilot-on-github/copilot-for-github-tasks/use-copilot-to-create-or-update-issues), [Jira Slack](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [Korey](https://www.shortcut.com/blog/introducing-korey-shortcuts-ai-product-manager/). | S–M | P+C (needs a "draft" state and an intake endpoint) | Prompt injection from external text; must never auto-create | **v1** (paste → drafts); Slack/email intake **later** |
| **Epic → subtasks breakdown** | **L/M**. Shipped by [Jira](https://community.atlassian.com/forums/Atlassian-AI-Rovo-articles/AI-Work-Breakdown-Is-Generally-Available/ba-p/2909859) and [GitHub](https://docs.github.com/en/copilot/how-tos/copilot-on-github/copilot-for-github-tasks/use-copilot-to-create-or-update-issues); third-party reviewers reportedly call the output generic when descriptions are thin (UNVERIFIED: a sub-agent saw it, with no URL kept). Opinion: useful as a checklist prompt, not as a plan. | S | P+C (needs a plugin UI action) | Generic filler subtasks pollute the backlog | **v1, folded into capture** (same draft flow); no separate feature |
| **Agents as assignees + GitHub coding-agent bridge** | **H** for scoped work ([Toub](https://devblogs.microsoft.com/dotnet/ten-months-with-cca-in-dotnet-runtime/)); 41 agents in Linear's directory ([Linear](https://linear.app/integrations/agents)) | M | **C** (actor type `agent`, delegation, agent session status) + P (bridges) | Review load; unsolicited bot output is resented ([#159749](https://github.com/orgs/community/discussions/159749)) | **v1** for core plumbing; GitHub bridge plugin **v1.x** |
| **Semantic Q&A / in-product chat over workspace** | **M**. Notion Q&A praised ([HN](https://news.ycombinator.com/item?id=44373724)); Rovo mixed ([HN](https://news.ycombinator.com/item?id=49185983)) | M–L (agent loop, citations, permissions) | P+C | Permission leaks if retrieval ignores ACLs; cost per query 10–100x a suggestion | **Later.** MCP + external LLM covers it first. |
| **NL bulk edits / command bar** | **L/M**. No usage evidence; Linear Agent and Plane Build do it ([Linear](https://linear.app/docs/linear-agent), [Plane](https://docs.plane.so/ai/plane-ai)). Plane needed separate Ask (read-only) and Autopilot modes. | M | P+C (needs a preview/confirm "plan" object) | Destructive mass edits; needs a dry-run diff | **Later**, behind dry-run preview |
| **Writing assistance in descriptions** | **L**. Opinion: commodity, since browsers, OSes and the user's own LLM already do it. Vendors still ship it ([Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [Plane](https://docs.plane.so/ai/plane-ai)), but I found no usage evidence. | S | P | Low; it adds noise | **Skip** as a product feature; allow a plugin |
| **Meeting notes → tasks** | **M**, but owned by dedicated tools (Granola is named on [HN](https://news.ycombinator.com/item?id=44373724)); hallucination detection is weak ([arXiv](https://arxiv.org/html/2407.11919v1)) | S once capture exists | P | Invented action items, wrong owners | **Later**, as an input to capture; don't build a recorder |
| **Estimation / slippage prediction** | **L**. Barely beats the median ([Tawosi](https://arxiv.org/abs/2201.05401), [GPT2SP](https://arxiv.org/pdf/2209.00437)) | M | P | False precision drives bad decisions | **Skip.** Ship deterministic throughput forecasts instead (no AI). |
| **Stale-task detection** | **M** as a rule; LLM adds nothing. Height's auto-close died with Height ([archived](http://web.archive.org/web/20250106082547/https://height.app/autonomous)) | S (SQL over D1 + cron) | C (rule) | Auto-closing real work | **v1 as a non-AI rule** (flag, never auto-close); skip the LLM |
| **NL automation rules** | **L/M**. Jira and Asana ship it ([Jira](https://support.atlassian.com/organization-administration/docs/atlassian-intelligence-features-in-jira-software/), [AI Studio](https://asana.com/product/ai/ai-studio)); no usage evidence found | L (needs a rule engine first) | C | Silent misbehaving rules | **Later.** Build the rule engine; NL is a thin layer on top. |
| **NL reporting / charts** | **L**. NL→JQL complaints ([HN](https://news.ycombinator.com/item?id=49185983)); no evidence found | M | P+C | Wrong numbers that look authoritative | **Skip** for now; via MCP instead |
| **"AI teammate" personas** (Asana-style 30 roles) | **L**. Vendor marketing; Gartner "agent washing" ([Gartner](https://www.gartner.com/en/newsroom/press-releases/2025-06-25-gartner-predicts-over-40-percent-of-agentic-ai-projects-will-be-canceled-by-end-of-2027)) | L | P | Cost, noise | **Skip.** Plugins are your agents. |

## 4. Implementation on this stack

### 4.1 Where things live: core vs plugin

**Inference, from your constraints and the docs above.** Plugins see only after-events and act only through the public API. Three things therefore **must** be in core, or every AI plugin will reinvent them badly:

1. **The model-provider interface and an `ai:invoke` API.** Plugins never hold provider keys. They call core, e.g. `POST /api/v1/ai/complete` and `/ai/embed`, with a scoped token. Core then applies, in one place:
   - the workspace's mode (off / Workers AI / BYO key)
   - the model allow-list
   - spend caps and rate limits
   - logging policy

   That gives one budget and one policy for every plugin, and the same endpoint goes in the MCP server. It is a policy chokepoint, **not enforcement**. Plugins are separate Workers in the self-hoster's account, and nothing stops one from binding `env.AI` or calling a provider directly. "AI off" is guaranteed only for core features and for plugins that use `ai:invoke`. For everything else, the admin controls it by what they install. Inference: a plugin manifest flag such as `uses_ai_directly: true`, shown at install, is the honest mitigation.
2. **The search index and `GET /api/v1/search?semantic=1` / `GET /api/v1/tasks/similar?text=…`.** The composer calls it synchronously for duplicate hints. Plugins and MCP use it instead of building their own indexes. Results must be filtered by the caller's permissions before they're returned. The ACL check happens on D1 rows, never inside the vector store.
3. **A `suggestion` resource.** It records task, property, proposed value, author (plugin or agent), rationale, confidence, and status (pending / accepted / rejected / auto-applied).
   - AI plugins **write suggestions, not fields**.
   - Workspace settings per team and per property: show / auto-apply above a confidence threshold / hide. This copies Linear's control model ([Linear](https://linear.app/docs/triage-intelligence)) and BugBug's confidence gate ([Mozilla](https://hacks.mozilla.org/2019/04/teaching-machines-to-triage-firefox-bugs/)).
   - Accept and reject events land in the activity log. **You'd then be the only tool that can show users its AI accept rate.** No vendor publishes one (section 2.1). That's a real differentiator for a skeptical audience.

**Also in core:**
- **Agent actors:** a member type `agent`, "delegate to" with the human kept as assignee, agent session status (working / waiting / errored / done) shown on the task, all mirroring [Linear's SDK model](https://linear.app/docs/agents-in-linear).
- **"Draft" task state** for capture and breakdown output.
- **Plugin-contributed actions:** "Break down", "Summarize" and similar buttons that fire an event at a plugin. The after-event model alone can't express "user clicked this". Inference: you need a `plugin.action.invoked` event.
- **Kill switches:** a per-user "hide AI", plus a per-workspace off switch. Evidence for why: [#159749](https://github.com/orgs/community/discussions/159749) and the [Rovo opt-out gap](https://support.atlassian.com/organization-administration/docs/deactivate-ai-in-apps).

**Plugins:** triage suggester, thread summarizer, weekly digest, capture/breakdown, GitHub coding-agent bridge, meeting-notes intake. Each plugin is a prompt plus a few API calls.

**Agents SDK: don't use it here.** In the Cloudflare Agents SDK, each agent is a Durable Object with local SQL storage ([Agents docs](https://developers.cloudflare.com/agents/)). That breaks your "DOs only for WebSocket fan-out" rule, and it creates a second per-agent store beside D1. Use these instead:

- **Queues** for event fan-out to AI work.
- **Workflows** for multi-step runs. Limits: 10,000 steps, 30s CPU per step (configurable up to 5 minutes), 1 GB state per instance ([limits](https://developers.cloudflare.com/workflows/reference/limits/)).
- **`step.waitForEvent`** as the human-approval gate, e.g. "apply these 14 edits?". Its default timeout is 24 hours and it can be set from 1 second to 365 days ([events](https://developers.cloudflare.com/workflows/build/events-and-parameters/)).

**Opinion:** if you later want a chat agent with streaming, relax the DO rule deliberately rather than by accident.

### 4.2 Model-provider interface

The interface core implements (a sketch, not code):

- `complete({ messages, tools?, schema?, maxTokens, purpose })` returns text or a structured object, plus usage.
- `embed({ texts, purpose })` returns vectors.
- `purpose` is an enum such as `triage | summary | capture | qa | agent`. It maps to a model per workspace, so admins can put triage on a bigger model and summaries on a cheap one. Linear's lesson that small models fail on nuanced routing ([Linear](https://linear.app/now/how-we-built-triage-intelligence)) is exactly why this mapping should be configurable rather than hardcoded.

The three backends:

| Mode | How | Data leaves the Cloudflare account? | Notes |
|---|---|---|---|
| **Off** (default) | No calls. Search falls back to FTS5 ([D1 supports FTS5](https://developers.cloudflare.com/d1/sql-api/sql-statements/)). | No | Every AI UI element hidden |
| **Workers AI** | `env.AI` binding | Stays with Cloudflare. "Does not use Customer Content… to train"; "does not retain inputs or outputs" after the request ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)) | Needs no external key. Rate limits: text generation 300 rpm, embeddings 3,000 rpm; **paid-only frontier models are capped at 20 rpm per account per model** ([limits](https://developers.cloudflare.com/workers-ai/platform/limits/)), which matters for backfills. |
| **BYO key** (Anthropic, OpenAI, others) | Through AI Gateway, with the key stored in Secrets Store and injected via `cf-aig-authorization` ([BYOK](https://developers.cloudflare.com/ai-gateway/configuration/bring-your-own-keys/)) | Yes, to the provider, "under its own terms" ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)) | Best quality per dollar; see 4.5 |

**Model picks for Workers AI** (from [models](https://developers.cloudflare.com/workers-ai/models/) and [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)):
- `@cf/zai-org/glm-4.7-flash`: tool calling, 131k context, $0.06/$0.40 per M tokens, **no paid plan required**. The cheap default.
- `@cf/openai/gpt-oss-120b` at $0.35/$0.75.
- `@cf/moonshotai/kimi-k2.6` at $0.95/$4, 262k context, paid plan, 20 rpm. For harder triage.
- Inference: none of these has been evaluated for triage quality. Run your own eval before making any of them a default.

### 4.3 Embeddings and Vectorize (and the one-D1 rule)

**D1 can't do vector search.** Its documented extensions are FTS5, JSON and math, and it doesn't mention vector extensions or loading your own ([D1 SQL](https://developers.cloudflare.com/d1/sql-api/sql-statements/)). Inference: sqlite-vec is therefore unavailable. A brute-force scan over BLOBs in D1 is possible for small workspaces, and the numbers below say it's within limits. Even so, I'd skip it in v1; it's a second code path.
- 10k tasks × 256 binary-quantized dimensions is about 320 KB per scan.
- D1 allows 2 MB rows and 50 MB results ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)).
- Workers get 128 MB of memory ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).

**Use Vectorize as a derived index, with D1 as the only source of truth.** The one-D1 rule holds if Vectorize contains nothing you can't rebuild from D1. Re-embedding is cheap enough (4.5) that you don't need to store vectors in D1.

**Layout:**
- **One index per deployment.** Name it with model and dimensions, e.g. `tasks-embgemma2-768`, because changing the model means re-embedding into a new index.
- **Namespace = workspace ID.** Up to 50,000 namespaces per index on paid, and the namespace filter is applied before metadata filters ([limits](https://developers.cloudflare.com/vectorize/platform/limits/), [filtering](https://developers.cloudflare.com/vectorize/reference/metadata-filtering/)).
- **Metadata indexes** on `project_id`, `status_category` and `kind` (task / comment / doc), up to 10. **Create them before the first insert**, or the existing vectors aren't filterable ([filtering](https://developers.cloudflare.com/vectorize/reference/metadata-filtering/)).
- **Vector ID** = `task:<id>` or `comment:<id>:<chunk>`, within the 64-byte limit. topK is at most 50 when values or metadata are returned ([limits](https://developers.cloudflare.com/vectorize/platform/limits/)).

**Writes are async.** Vectorize logs writes immediately, but they become queryable only after an async job, "within minutes" for batched loads ([insert docs](https://developers.cloudflare.com/vectorize/best-practices/insert-vectors/)). Two consequences:
- Duplicate detection must also run an **FTS5 query over recently created D1 rows**, or two people filing the same bug ten seconds apart won't see each other.
- Batch the upserts through a Queue consumer.

**Search:** combine FTS5 BM25 results and Vectorize results with reciprocal-rank fusion, then filter by ACL in D1. Optionally rerank with `@cf/baai/bge-reranker-base` at $0.003/M ([pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)). Fusion and reranking are a standard technique and my recommendation; I haven't benchmarked them here.

**Embedding model:** `@cf/google/embeddinggemma-2`, 768 dimensions (Matryoshka-truncatable to 512/256/128), $0.0017/M tokens ([model](https://developers.cloudflare.com/workers-ai/models/embeddinggemma-2/), [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)). `bge-m3` at $0.012/M is the multilingual alternative. Under BYO-key mode, still embed with Workers AI: it's effectively free, and it keeps the index independent of the chat provider. **Opinion:** the only reason not to is a self-hoster who wants zero AI calls at all, and that self-hoster gets FTS5.

**Alternative:** Cloudflare's managed **AI Search** does hybrid search with metadata filtering ([AI Search](https://developers.cloudflare.com/ai-search/)). Its docs page doesn't give pricing, limits or the tenant-isolation model. Skip it until those are documented; your ACL-aware retrieval needs control it may not give.

### 4.4 AI Gateway

What AI Gateway gives you:
- **BYO keys** in Secrets Store, with aliases and rotation without code changes ([BYOK](https://developers.cloudflare.com/ai-gateway/configuration/bring-your-own-keys/)).
- **Rate limiting** ([docs](https://developers.cloudflare.com/ai-gateway/features/rate-limiting/)).
- **Model fallback and routing** via aliases ([routing](https://developers.cloudflare.com/ai-gateway/features/routing/)).
- **Analytics** for tokens and cost ([docs](https://developers.cloudflare.com/ai-gateway/observability/analytics/)).
- **DLP**, with two predefined profiles free.

Core features are free on all plans ([pricing](https://developers.cloudflare.com/ai-gateway/reference/pricing/)). Caveats, stated bluntly:

- **Caching is exact-match only.** Semantic caching is "planned" ([caching](https://developers.cloudflare.com/ai-gateway/features/caching/)). For summaries over changing threads, the hit rate will be close to zero. It's useful only for idempotent re-runs, such as re-processing the same event.
- **Logging and caching store prompt content** ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)). Default both **off** for self-hosters, and say so in the setup wizard.
- **Log retention:**
  - Legacy logs: 100k on the free plan, 10M per gateway on paid.
  - Gateways created after 2026-09-24 use Workers Logs pricing instead.
  - Unified Billing adds a 5% fee on credit purchases.
  - Guardrails are billed as Llama Guard 3 8B inference.
  - Source for all four: [pricing](https://developers.cloudflare.com/ai-gateway/reference/pricing/).
- **Prompt caching at the provider** (Anthropic) is the cache that actually matters: cache reads cost 0.05x input on Sonnet/Opus 5.5 and 0.1x on Haiku 5.5 ([Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing)). Put the static workspace context (labels, teams, members, guidance) first in the prompt so it caches.

### 4.5 Cost estimates

**Unit prices** (per M input / output tokens):

| Model | Input | Output | Source |
|---|---|---|---|
| Workers AI glm-4.7-flash | $0.06 | $0.40 | [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) |
| Workers AI gpt-oss-120b | $0.35 | $0.75 | same |
| Claude Haiku 5.5 (prompts ≤100k tokens) | $0.10 | $0.50 | [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing) |
| Claude Sonnet 5.5 | $2 | $10 | same |
| OpenAI gpt-6-luna | $0.10 | $0.50 | [OpenAI](https://developers.openai.com/api/docs/pricing) |
| OpenAI gpt-5-nano | $0.05 | $0.40 | same |

Other price inputs:
- **Workers AI free allowance:** 10,000 neurons a day, which is $0.11 a day at $0.011 per 1k neurons, or about $3.30 a month of inference ([pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)).
- **Anthropic Batch API:** 50% off, which suits weekly digests ([Anthropic](https://platform.claude.com/docs/en/about-claude/pricing)).

**Blunt finding:** Workers AI is **not** cheaper than BYO small models. Haiku 5.5 and gpt-6-luna cost about the same as glm-4.7-flash and less than gpt-oss-120b. The case for Workers AI is **no external key, no third-party processor, one bill and one account**. It's a privacy and ops argument, not a cost one.

**Per operation** (my token assumptions are in the first column; the dollar figures are arithmetic on the unit prices above):

| Operation | glm-4.7-flash | gpt-oss-120b | Haiku 5.5 | Sonnet 5.5 |
|---|---|---|---|---|
| Embed a task (500 tokens) with embeddinggemma-2 | ~$0.000001 | — | — | — |
| Triage suggestion (4k in: task + 10 similar + labels/members; 300 out) | $0.0004 | $0.0016 | $0.0006 | $0.011 |
| Thread summary (8k in / 400 out) | $0.0006 | $0.0031 | $0.0010 | $0.020 |
| Epic → draft subtasks (6k in / 2k out) | $0.0012 | $0.0036 | $0.0016 | $0.032 |
| Weekly project digest (40k in / 1.5k out) | $0.003 | $0.015 | $0.005 | $0.095 (≈$0.048 batched) |
| Q&A / NL-command agent loop (5 turns, 60k cumulative in / 3k out, uncached) | $0.005 | $0.023 | $0.0075 | $0.15 (much less with prompt caching) |

**A 25-person workspace for a month.** Assumed volume: 1,500 new tasks triaged, 3,000 summaries, 40 digests, 50 breakdowns, 600 agent/Q&A runs.

| Model | Monthly cost | Note |
|---|---|---|
| glm-4.7-flash | **~$5.50** | Mostly covered by the free neuron allowance |
| Haiku 5.5 | **~$8.60** | |
| Sonnet 5.5 for everything | **~$170** | Over half of it is Q&A and summaries |

- **Vectorize** for about 30k vectors at 768 dimensions is 23M stored dimensions. That's 13M over the paid allowance of 10M, so about $0.01 a month at $0.05 per 100M. The 10k queries a month (7.7M queried dimensions) stay inside the 50M allowance. Effectively $0. Cloudflare's own example of 50k vectors and 200k queries costs $1.94 ([Vectorize pricing](https://developers.cloudflare.com/vectorize/platform/pricing/)).
- **Re-embedding everything** for 100k tasks × 500 tokens costs about $0.09 on embeddinggemma-2.
- **Opinion:**
  - Default to a cheap model per purpose. Let admins move triage up to a bigger model.
  - Put a hard monthly cap in core.
  - Q&A is the cost driver, which is one more reason to leave it to external MCP clients first.

### 4.6 Self-host privacy stance (recommendation)

1. **AI off by default**, with no AI UI shown until an admin turns it on. FTS5 search and the non-AI stale-task rule work without it. This matches the strongest user signal in the research (section 2.3) and the 37signals position ([privacy](https://37signals.com/policies/privacy)). It's also a clean contrast with Plane, which puts self-hosted AI in its Commercial Edition and requires OpenSearch plus a second Postgres ([Plane](https://developers.plane.so/self-hosting/govern/plane-ai/configure-plane-ai)). Your AGPL build can have all of it, for free, on one D1.
2. **Three tiers, chosen per workspace:**
   - Off.
   - Workers AI: data stays in the self-hoster's own Cloudflare account, with no training and no retention ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)).
   - BYO key through AI Gateway: an explicit "this sends task content to <provider>" warning.
3. **Embeddings can be enabled separately from generation.** Many self-hosters will accept semantic search on Workers AI and refuse LLM generation.
4. **Gateway logging and caching off by default.** Activity log entries record that AI ran, never the prompt.
5. **Per-user "hide AI"** and **per-user opt-out from having one's comments sent to a model**. Inference: the second will come up in EU deployments.
6. **Prompt-injection hygiene.** Text from Asks, email and Slack is attacker-controlled. An LLM plugin holding a write token, given untrusted text and an outbound channel, is the "lethal trifecta" behind the Notion exfiltration threads ([HN](https://news.ycombinator.com/item?id=45303966), [HN](https://news.ycombinator.com/item?id=46531565)). Default AI plugin scopes:
   - `suggestions:write` plus read access.
   - No field writes, no outbound network except core's AI endpoint.
   - Never render model output as clickable external links without sanitizing.
7. **For your hosted cloud,** pass provider cost through as credits, the way Linear does ([AI credits](https://linear.app/docs/ai-credits)), or include a cheap-model allowance. Don't build a credit marketplace in v1.

## 5. What not to build

1. **Story-point / effort prediction.** Learned estimators barely beat "median of past stories" ([Tawosi](https://arxiv.org/abs/2201.05401), [GPT2SP](https://arxiv.org/pdf/2209.00437)), and the target itself is noisy. If you want forecasting, do Monte Carlo on historical throughput from your own D1 data. It's deterministic, explainable, and involves no AI.
2. **LLM "risk of slippage" scores.** No evidence they work. They produce authoritative-looking numbers that managers will act on. Use rules instead: overdue, blocked for more than N days, scope added after the cycle started.
3. **Autonomous backlog pruning or auto-close of stale tasks.** Height marketed "close stale tasks" ([archived](http://web.archive.org/web/20250106082547/https://height.app/autonomous)) and is gone (without a stated reason). Plane's Autopilot mode exists, but no evidence says anyone trusts it. Flag stale tasks with a rule, never auto-close them.
4. **Unsolicited AI-authored issues and comments.** This is the most-hated AI pattern on GitHub ([#159749](https://github.com/orgs/community/discussions/159749); [ads in PRs](https://www.theregister.com/2026/03/30/github_copilot_ads_pull_requests)). AI output goes to drafts and suggestions that a human accepts.
5. **Your own coding agent.** GitHub, Linear (on top of Claude Code and Codex harnesses), Cursor, Devin and dozens of others already run them ([Linear directory](https://linear.app/integrations/agents)). Be the best place to *assign* work to them.
6. **A natural-language automation builder before a rule engine exists.** The NL layer is a thin translator. With no engine underneath, there's nothing to translate into.
7. **NL reporting and charts.** No evidence they get used. Practitioners complain that NL→JQL fails even on simple queries ([HN](https://news.ycombinator.com/item?id=49185983)). A wrong chart is worse than none. Expose report data through API and MCP, and let the user's model do it.
8. **"Improve writing" buttons in every text box.** It's a commodity, it clutters the UI, and it trains users to see AI as noise ([Atlassian users hiding Rovo with CSS](https://community.atlassian.com/forums/Jira-questions/Allow-individual-users-to-disable-hide-Rovo-AI-features-without/qaq-p/3264399)).
9. **A built-in general chatbot as the v1 AI story.** It's the most expensive feature per use (section 4.5), and its permission and leak surface is the largest. External LLMs over your MCP server already do it, and users choose that path ([HN](https://news.ycombinator.com/item?id=48321999), [Atlassian MCP growth](https://www.atlassian.com/blog/company-news/shareholder-letter-q1fy27)).
10. **Persona "AI teammates"** (Asana's 30 roles). Plugins already are your agents. Personas are marketing.
11. **Semantic caching, credit marketplaces, multi-provider routing UIs.** These are infrastructure for problems you don't have yet. AI Gateway's alias fallback is enough ([routing](https://developers.cloudflare.com/ai-gateway/features/routing/)).
12. **The Cloudflare Agents SDK, under the current DO rule.** It's Durable Object-based ([Agents](https://developers.cloudflare.com/agents/)). Use Workflows and Queues.

## 6. Open questions and unverified items

- **GitHub agent API:** can an external plugin assign a GitHub issue to the Copilot cloud agent through the API? It's needed for a fully automated bridge. **UNVERIFIED**: the docs I read describe assignment in the UI ([docs](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/kick-off-a-task)).
- **Open-model triage quality:** there is no benchmark of open Workers AI models on PM triage. Build a small eval from your own import data, e.g. Linear or Jira exports with known labels, before picking a default.
- **Unverified sub-agent claims (SNIPPET / UNVERIFIED):**
  - Octoverse "40% of PRs agent-started"
  - Asana "~25% of net new ARR"
  - per-agent acceptance rates in the AIDev papers
  - ClickUp help-centre plan details
  - GitHub cloud-agent overall GA date
  - Linear auto-apply changelog date
  - Atlassian's pre-FY26 AI MAU series
- **Plane Community Edition** having no AI is an inference (section 1).
- **Vectorize visibility latency:** the docs give no number beyond "within minutes" for batches ([insert docs](https://developers.cloudflare.com/vectorize/best-practices/insert-vectors/)). Measure it before relying on Vectorize alone for duplicate detection.
