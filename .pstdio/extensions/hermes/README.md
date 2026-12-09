# Hermes

Hermes adds a **Hermes** session harness and a **Supervisor** page to the project. Open Supervisor from the project sidebar. Use **Project activity** to comment to Hermes and see completed Planner tickets. A comment starts its own Hermes session with the current project backlog count. Expand its replies to continue the conversation in the same session, or select **Open Hermes session** to open it in the workbench. In Supervisor, Hermes can answer backlog count questions from read-only Planner data for the current project. The count excludes archived and draft tickets. A Hermes agent that can run the Prompt Studio CLI can also post an update with `pst pstdio.hermes post-update --project-id <project-id> --message "Release smoke passed"`. The gateway runs in its own environment, so configure its CLI access there.

## Connect Hermes

1. Install [Hermes Agent](https://hermes-agent.nousresearch.com/docs/getting-started/installation) and configure its model with `hermes model`.
2. Enable the [Hermes API server](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server) in that profile. Set `API_SERVER_ENABLED=true` and a private `API_SERVER_KEY`, then run `hermes gateway run`. Use a Hermes gateway with the native Runs API. Its default local address is `http://127.0.0.1:8642`.
3. Run the repository's normal `bun install` and open it as a Prompt Studio project. In **Extensions → Hermes → Settings**, find **Connections** and save the Hermes gateway URL and API key. Use the server origin without `/v1`. The key stays with the Prompt Studio host.
4. Open **Supervisor** and post a comment in **Project activity**. The connected gateway handles inference. You can also select **Hermes** when creating a regular Prompt Studio session.

To try project updates, mark a ticket Done in the project's Planner.
