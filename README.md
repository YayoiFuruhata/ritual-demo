# Ritual

A personal journaling and habit tracker I use every day.

I first built a version of this in R Shiny during COVID. In 2025 I started rebuilding it from scratch with AI coding agents (Claude, Cursor, GitHub Copilot, Codex). I design the app, write the specs and the rules the agents work under, and review what they build - the agents write most of the code.

This is a public demo copy. It has none of my personal data, and anything that would connect to an outside account runs on demo data instead.

## What's in it

- Journal - daily entries with prompts and search
- Mood tracking
- Habits
- Goals, with progress analytics
- People - notes for keeping in touch with friends
- Insights and a daily summary dashboard
- Calendar quick-add (demo data in this copy)

## Run it locally

    cd sveltekit
    npm install
    npm run dev

Then open the local address it prints.

## Built with

SvelteKit (Svelte 5, TypeScript), Vitest for unit tests, Playwright for end-to-end tests.
