# Portal

The StorePulse app: React pages in `client`, the AppKit server in `server`, database migrations in `db` and browser tests in `e2e`.

Start with the [main README](../../README.md). It covers what the app does, how permissions work, and how to run and deploy it. Run every command from the repository root, not from this folder.

- [Pages](../../docs/pages.md): what each page shows and how the client is split
- [Database and API](../../docs/database-and-api.md): tables, roles, grants and database commands

For local settings, copy `.env.example` to `.env` in this folder. Git ignores `.env`. Take care: approving a request while running locally makes a real change in Databricks, as you.
