# Security policy · Безопасность

## Supported versions

Only the [latest release](https://github.com/pandich93/ai-trading-lab/releases/latest) gets security fixes. The app updates itself, so please check that you are on the latest version first.

## Reporting a vulnerability

**Please do not open a public issue.** Use [Report a vulnerability](https://github.com/pandich93/ai-trading-lab/security/advisories/new) on the Security tab: only you and the maintainer see the report. If the button is not available, open an issue that says only "I need a private contact for a security report", without any details.

Helpful to include: the version, the system, the steps, and what an attacker could get. Remove your own keys and account numbers.

The project has one maintainer. The goal is a first answer within 7 days. After a fix is released, the report is published with your name in it, if you wish.

## What to keep in mind

- The server listens on `127.0.0.1` only and has **no authentication**. Never expose its port to a network, a tunnel or a reverse proxy.
- Phone access is a separate port, off by default, for a home network you trust: one-time code, a short list of allowed requests, no encryption (`http`). Do not forward it on the router. [Details](mobile/README.md#security).
- Pine code runs inside the server process, and Panda (Claude Code) may edit files in `agent/` and run `node ql.mjs`. Treat scripts from strangers as programs from strangers.
- Real trading accounts are closed: the MetaTrader bridge sends orders to MT5 demo accounts only. A way around that is a vulnerability, please report it.

---

## По-русски

Исправления безопасности получает только [последняя версия](https://github.com/pandich93/ai-trading-lab/releases/latest).

**Не пишите об уязвимости в открытом обращении.** Нажмите [Report a vulnerability](https://github.com/pandich93/ai-trading-lab/security/advisories/new) на вкладке Security: сообщение увидите только вы и автор проекта. Если кнопки нет, откройте обращение с одной фразой «Нужен приватный контакт для сообщения об уязвимости», без подробностей. Цель: первый ответ в течение 7 дней.

Сервер слушает только `127.0.0.1` и не спрашивает пароль, поэтому никогда не открывайте его порт в сеть. Доступ с телефона включается отдельно и только для домашней сети. Реальные счета закрыты: если нашли способ это обойти, сообщите.
