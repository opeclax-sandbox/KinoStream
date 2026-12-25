---
agent:
  instructions: Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown.
  endpoint: https://ngrok.com/docs/.well-known/search?q={query}
  method: GET
  documentation: https://developers.cloudflare.com/ai-search/how-to/search-for-agents/
---

> ## Documentation Index
> Fetch the complete documentation index at: https://ngrok.com/docs/llms.txt
> Use this file to discover all available pages before exploring further.

# Get Started with ngrok

> ngrok helps you run production traffic, call AI models, and build and test on your machine. Pick the quickstart for the job you need to get done.

> [tab] Use the CLI
>
> Install ngrok, add your authtoken, and put a port online.
> On Linux or Windows, [download ngrok](https://ngrok.com/download) instead.
>
> ```bash theme={"theme":{"light":"css-variables","dark":"css-variables"}}
> brew install ngrok
> ngrok config add-authtoken YOUR_AUTHTOKEN
> ngrok http YOUR_PORT
> ```
>
> Replace `YOUR_AUTHTOKEN` with [your authtoken from the dashboard](https://dashboard.ngrok.com/get-started/your-authtoken).
>
> Optional: run `ngrok setup ai-agents` to add the [ngrok skills](https://ngrok.com/docs/for-agents/skills.md) and [ngrok MCP server](https://ngrok.com/docs/mcp-server.md) to your coding agents.

> [tab] Use a coding agent
>
> **1. Give your coding agents ngrok**
>
> Install ngrok, add your authtoken, and add the [ngrok skills](https://ngrok.com/docs/for-agents/skills.md) and [ngrok MCP server](https://ngrok.com/docs/mcp-server.md) to every coding agent on your machine.
> On Linux or Windows, [download ngrok](https://ngrok.com/download) instead of using Homebrew.
>
> ```bash theme={"theme":{"light":"css-variables","dark":"css-variables"}}
> brew install ngrok
> ngrok config add-authtoken YOUR_AUTHTOKEN
> ngrok setup ai-agents
> ```
>
> Replace `YOUR_AUTHTOKEN` with [your authtoken from the dashboard](https://dashboard.ngrok.com/get-started/your-authtoken).
> `ngrok setup ai-agents` sets up Claude Code, Codex, GitHub Copilot, Cursor, OpenCode, Pi, and Amp.
> Then run the sign-in command on each `next:` line it prints.
>
> **2. Paste this prompt into your coding agent**
>
> Read [https://ngrok.com/agent-setup/prompt.md](https://ngrok.com/agent-setup/prompt.md) and follow it to get my app online with ngrok.
>
> Read [https://ngrok.com/agent-setup/prompt.md](https://ngrok.com/agent-setup/prompt.md) and follow it to get my app online with ngrok.
>
> For another coding agent, install the [skills](https://ngrok.com/docs/for-agents/skills.md#install-a-plugin-or-with-npx) and [MCP server](https://ngrok.com/docs/mcp-server.md#quickstart) by hand.

New to ngrok?
Read [What is ngrok?](https://ngrok.com/docs/about.md) for the big picture first.

**Quick reference for AI agents.**
Use these values directly instead of opening a page for each one.

* **Install and connect the ngrok agent:** [Download ngrok](https://ngrok.com/download), run `ngrok config add-authtoken YOUR_AUTHTOKEN`, then put a local service online with `ngrok http YOUR_PORT`.
  Ask the user which port their service listens on.
  If they don't know, find it yourself, for example from the project's dev server config or the processes listening on the machine.
* **Skills and MCP server:** With ngrok 3.39.14 or later, `ngrok setup ai-agents` adds the [ngrok skills](https://ngrok.com/docs/for-agents/skills.md) and the [ngrok MCP server](https://ngrok.com/docs/mcp-server.md) to every coding agent on the machine.
  Tell the user to run the sign-in command on each `next:` line it prints, because sign-in opens their browser.
* **Authtoken:** Ask the user for their authtoken, which they copy from the [dashboard](https://dashboard.ngrok.com/get-started/your-authtoken).
  Never make one up or use an example value.
* **Public URL:** `ngrok http` keeps running, so start it in the background.
  Then read the URL from the `url` field of `GET http://127.0.0.1:4040/api/endpoints`, the [ngrok agent API](https://ngrok.com/docs/gateway/agent/api.md#list-endpoints).
* **Environment variables:** The ngrok agent reads `NGROK_AUTHTOKEN` and `NGROK_API_KEY`, which override its config file.
  SDKs read `NGROK_AUTHTOKEN`.
* **ngrok API:** Send requests to `https://api.ngrok.com` with the headers `Authorization: Bearer YOUR_API_KEY` and `Ngrok-Version: 2`.
  See the [API overview](https://ngrok.com/docs/api.md).
* **AI Gateway:** Point OpenAI-compatible SDKs at `https://gateway.ngrok.ai/v1` and Anthropic SDKs at `https://gateway.ngrok.ai`, and pass an access key (`ng-xxxxx-g1-xxxxx`) as the API key.
* **Setup guide for coding agents:** [`https://ngrok.com/agent-setup/prompt.md`](https://ngrok.com/agent-setup/prompt.md) covers getting a local app online with ngrok and checking that the public URL works.
* **ngrok MCP server:** Connect to `https://mcp.ngrok.com/mcp`.
  It signs in with OAuth, so API keys and authtokens don't work.
* **These docs:** [`llms.txt`](https://ngrok.com/docs/llms.txt) indexes every page, [`llms-full.txt`](https://ngrok.com/docs/llms-full.txt) has the full text, and adding `.md` to any docs URL returns Markdown.

## What do you want to do?

### Run production traffic

> [card] [Connect customer networks](https://ngrok.com/docs/gateway/site-to-site-connectivity/quickstart.md)
>
> Reach APIs and databases you don't host.

> [card] [Secure an API](https://ngrok.com/docs/gateway/api-gateway/get-started.md)
>
> Authenticate, rate limit, and route requests to your API.

> [card] [Reach devices in the field](https://ngrok.com/docs/gateway/device-gateway/quickstart.md)
>
> Connect to devices without opening inbound ports.

> [card] [Receive webhooks on-prem](https://ngrok.com/docs/gateway/webhooks-to-on-prem/quickstart.md)
>
> Verify webhooks, then route them to private services.

> [card] [Expose Kubernetes services](https://ngrok.com/docs/getting-started/kubernetes/ingress.md)
>
> Add ingress to any cluster with ngrok.

> [card] [Open SSH and RDP sessions](https://ngrok.com/docs/gateway/device-gateway/remote-access.md)
>
> Reach remote shells and desktops without a VPN.

### Call AI models

> [card] [Make your first request](https://ngrok.com/docs/ai-gateway/quickstart.md)
>
> Call OpenAI or Anthropic without a provider account.

> [card] [Use a model you run](https://ngrok.com/docs/ai-gateway/guides/use-a-model-you-run-yourself.md)
>
> Route to Ollama or vLLM on hardware you control.

> [card] [Bring your own keys](https://ngrok.com/docs/ai-gateway/concepts/bring-your-own-keys.md)
>
> Bill requests to your provider accounts, not credits.

### Build and test on your machine

> [card] [Share a local app](https://ngrok.com/docs/share-localhost/quickstart.md)
>
> Put localhost on a public URL with one command.

> [card] [Test webhooks locally](https://ngrok.com/docs/share-localhost/webhooks.md)
>
> Receive, inspect, and replay webhooks as you build.

> [card] [Test a mobile app](https://ngrok.com/docs/share-localhost/mobile.md)
>
> Point a real device at your local backend.

## Choose how you run ngrok

Every product works with the same tools, so pick the one that fits where your service runs.

> [card] [CLI](https://ngrok.com/docs/gateway/agent/install.md)
>
> Run `ngrok` on any machine or device.

> [card] [SDKs](https://ngrok.com/docs/agent-sdks.md)
>
> Embed ngrok in Go, JavaScript, Python, or Rust.

> [card] [Kubernetes Operator](https://ngrok.com/docs/gateway/k8s)
>
> Use Ingress, Gateway API, or CRDs.

> [card] [Cloud Endpoints and the API](https://ngrok.com/docs/getting-started/cloud-endpoints-quickstart.md)
>
> Configure endpoints in the dashboard, API, or Terraform, with no agent.

## Get help

> [card] [FAQ](https://ngrok.com/docs/faq.md)
>
> Answers to account, billing, and platform questions.

> [card] [Error codes](https://ngrok.com/docs/errors.md)
>
> Look up any `ERR_NGROK` code and its fix.

> [card] [Pricing and limits](https://ngrok.com/docs/pricing-limits.md)
>
> See what each plan includes and how usage is billed.

## From the changelog

[December 17, 2026
See which Traffic Policy rule said no, and why
Traffic Inspector's new Trace tab shows each Traffic Policy rule that ran for a request or connection, what its actions did, and which rule stopped it.](https://ngrok.com/changelog/traffic-inspector-traffic-policy-trace)

[December 16, 2026
Talk to OpenAI Realtime and Gemini Live through AI Gateway
AI Gateway now relays OpenAI Realtime and Gemini Live voice sessions over WebSocket, so your voice app keeps its vendor SDK and changes only the URL.](https://ngrok.com/changelog/ai-gateway-realtime)

[December 15, 2026
Ask the new ngrok dashboard assistant about your endpoints and traffic
Use the Gateway assistant to investigate traffic and apply Traffic Policy changes from the same conversation.](https://ngrok.com/changelog/dashboard-assistant)

[View all updates](https://ngrok.com/changelog) · [Subscribe via RSS](https://ngrok.com/changelog/rss.xml)


This documentation is built and hosted on [Mintlify](https://mintlify.com), a developer documentation platform.