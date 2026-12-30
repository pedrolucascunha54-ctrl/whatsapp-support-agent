# whatsapp-support-agent

A support agent for WhatsApp groups, built with Claude Code. It answers from your own documents and
hands over to a person when it should not answer.

*Agente de suporte para grupos de WhatsApp: responde com base no seu material e chama o dono quando
não deve responder. Código em português.*

## What it does

- Ignores social messages and answers only questions covered by the files in `conhecimento/`
- Waits first, so a person can answer, and stays quiet if they do
- Tries a stronger Claude model when the first one does not know
- Escalates refunds, payments and complaints to the owner
- Learns from the owner's answers to escalated questions
- Can propose simple changes to a customer's bot, applied only after the customer confirms

## Run the tests

```bash
node --test test/*.test.js
```

Node.js 20+, no npm dependencies. The tests send no messages and need no API key.

## Configuration

Copy `.env.exemplo` to `.env`, fill in your own values and replace the sample files in `conhecimento/`.
A real installation needs an Anthropic API key and an Evolution API server.
