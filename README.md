# BookReserve

An interactive university library project by **Mohammed Lamzaouaq**.

**[Try the demo](https://medlamz.github.io/bookreserve-showcase/)** · **[Request source code on LinkedIn](https://www.linkedin.com/in/mohammed-lamzaouaq-346617424/)**

Choose **Explorer sans compte** to enter the French-language demo. Search for *Computer Networks*, reserve the last copy, then open **Mes livres**. Select **Déclarer le retrait** to turn the reservation into a loan. Return the book and check the stock again.

The demo runs in your browser. It uses fictional accounts, local storage and simulated email links. Use fictional details only. No Azure account is required.

## How the original Azure application works

![BookReserve Azure architecture showing browser requests, SQL checks, automated reminders and direct account emails](docs/architecture.svg)

Azure Functions sends account verification and password reset messages through Communication Services Email. For reservations and loans, Functions starts a Logic Apps workflow. It requests confirmation immediately, then checks SQL before each reminder or deadline notice.

GitHub Actions deployed the frontend to Azure Storage. Azure Monitor and Application Insights tracked function executions, request failures and response times.

## Source access

This repository contains the standalone browser demo. The original Azure project, Python backend, database scripts and workflow configuration are private. [Message me on LinkedIn to request access](https://www.linkedin.com/in/mohammed-lamzaouaq-346617424/).
