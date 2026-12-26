#!/bin/sh
# Refreshes sources/: the owner's public skill repositories and a copy of the few files of the OpenAlgo server that the
# build reads. Only reads the sibling folder ../openalgo (git archive of origin/main), never changes it.
set -eu
cd "$(dirname "$0")/.."
mkdir -p sources
for repo in openalgo-skills openalgo-algo-skills openalgo-execution-skills openalgo-indicator-skills vectorbt-backtesting-skills openscript-skill; do
  if [ -d "sources/$repo/.git" ]; then git -C "sources/$repo" pull -q --ff-only; else git clone -q --depth 1 "https://github.com/marketcalls/$repo.git" "sources/$repo"; fi
  echo "$repo $(git -C "sources/$repo" rev-parse --short HEAD)"
done
out="$PWD/sources/openalgo-server"
next="$out.next"
rm -rf "$next" && mkdir -p "$next"
(
  cd ../openalgo
  git ls-tree -r --name-only origin/main | grep -E '^broker/[^/]+/plugin\.json$' >"$next/PATHS"
  xargs git archive origin/main -- \
    broker/deltaexchange/database/master_contract_db.py broker/coindcx/database \
    services/flow_node_contracts.py services/flow_workflow_validator.py services/flow_executor_service.py \
    broker/coindcx/api/order_api.py broker/coindcx/mapping/transform_data.py \
    broker/deltaexchange/api/order_api.py broker/deltaexchange/mapping/transform_data.py \
    services/flow_price_monitor_service.py services/flow_scheduler_service.py \
    services/flow_order_update_monitor_service.py services/flow_openalgo_client.py \
    services/close_position_service.py services/indicator_service.py services/option_greeks_service.py \
    blueprints/flow.py blueprints/leverage.py openscript_host/openscript_runner.py \
    sandbox/order_manager.py database/market_calendar_db.py utils/broker_setup_guide.py \
    restx_api utils/constants.py frontend/src/types/flow.ts frontend/src/lib/flow \
    .claude/skills/openscript .claude/skills/flow-builder .claude/skills/backtesting \
    .claude/skills/chart-indicator .claude/skills/python-strategy docs/prompt/flow-import-format.md \
    <"$next/PATHS" | tar -x -C "$next"
  git rev-parse --short origin/main >"$next/COMMIT"
)
rm -rf "$out" && mv "$next" "$out"
echo "openalgo $(cat "$out/COMMIT")"
