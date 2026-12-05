"""Run every stage in order: parse reports, (scans if a Grok key is set), rules, ranking, drafts.

Each stage can also run on its own, e.g. `python -m agent.rules.checks`.
"""
import os

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from agent.actions import drafts
from agent.ingest import parse_text
from agent.rules import checks, rank

print("== 1. Parse text inspection reports")
parse_text.run()
if os.environ.get("XAI_API_KEY") and os.environ.get("GROK_VISION_MODEL"):
    print("\n== 2. Extract scanned reports with Grok vision")
    from agent.ingest import extract_scans
    extract_scans.run()
else:
    print("\n== 2. Skipped scanned reports (set XAI_API_KEY and GROK_VISION_MODEL to enable)")
from agent.common import grok
if grok.ready("text"):
    print("\n== 2b. Read real town reports with Grok")
    from agent.ingest import extract_public
    extract_public.run()
else:
    print("\n== 2b. Skipped real town reports (set XAI_API_KEY and GROK_TEXT_MODEL to enable)")
print("\n== 3. Rule checks")
checks.run()
print("\n== 4. Risk ranking")
rank.run()
print("\n== 5. Draft actions")
drafts.run()
print("\n== 6. Decide: one decision per bridge, crews planned across all bridges")
from agent.decide import engine
engine.run()
print("\nDone. Start the review app with:  streamlit run agent/app/app.py")
