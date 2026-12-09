# From Python

For someone whose tools are Python: how to put the Harness around a model that Inspect, DSPy or your own code calls,
and how to read what it keeps.

The Harness is JavaScript, and it stays one implementation: the VIABLE Engine and both hosted platforms run these
same files. Python reaches it over HTTP, which takes no Python package.

## Around the model you already call

The [gateway](with-your-stack.md) is an OpenAI-compatible endpoint. Start it once and point your client at it:

```sh
npx @viable-lab/harness gateway --upstream https://api.openai.com/v1 --teaching fractions.json --reviewer-model your-reviewer --data-dir ./records
```

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8090/v1")
reply = client.chat.completions.create(
    model="your-model",
    messages=[{"role": "system", "content": "You are a tutor."}, {"role": "user", "content": "i got 2/5"}],
    extra_headers={"X-Viable-Learner": "L-7F3KQ2", "X-Viable-Condition": "try-first"},
)
```

Every call gets what its moment needs, each reply is checked, and each learner's turns are kept and counted before
their next reply ([what the learner has done so far](policy.md#what-the-learner-has-done-so-far)).

**Inspect.** An OpenAI-compatible endpoint is a model provider by name. With the gateway on port 8090:

```sh
export VIABLE_BASE_URL=http://127.0.0.1:8090/v1
export VIABLE_API_KEY=$OPENAI_API_KEY
inspect eval tutoring.py --model openai-api/viable/your-model
```

The same task run against the provider directly and against the gateway is a comparison of a model with and without
the Harness.

**Anything else** that takes a base URL (DSPy, LangChain, LlamaIndex, LiteLLM) works the same way:
[with your stack](with-your-stack.md) has each one run as written.

## Read what it kept

Records are JSON, one file per turn, under `gateway/<activity>/records/<learner>/` in the folder you gave. The export
commands turn them into tables:

```sh
npx @viable-lab/harness export records/gateway/*/records/*/*.json > turns.csv
npx @viable-lab/harness export records/gateway/*/records/*/*.json --format datashop > transactions.txt
```

```python
import pandas as pd

turns = pd.read_csv("turns.csv")                      # one row per turn: learner, condition, act, rule, verdict, ...
turns.groupby(["condition", "act"]).size()

tx = pd.read_csv("transactions.txt", sep="\t")       # DataShop's tutor transaction format
graded = tx[tx["Outcome"].isin(["CORRECT", "INCORRECT"]) & tx["KC (Default)"].notna()]
graded = graded.assign(correct=(graded["Outcome"] == "CORRECT").astype(int), order_id=range(len(graded)), user_id=graded["Anon Student Id"])
```

`graded` is what pyBKT fits, with the columns it doesn't know by name given in `defaults`:

```python
from pyBKT.models import Model

model = Model()
model.fit(data=graded, defaults={"order_id": "order_id", "skill_name": "KC (Default)", "correct": "correct"})
```

[Run a study with it](studies.md) says what each column means.

## Tools without a server

The hosted MCP server at `https://api.viablelab.org/mcp` answers `prepare_task`, `next_item` and the lookups with no
key and no install, from any MCP client, Python ones included ([MCP](mcp.md)).

## What isn't there

There is no `pip install`. A typed client for `prepare`, `check` and `record` would be generated from the
[schemas](../schemas/) and held to the [conformance fixtures](../conformance/README.md), so it can't drift from the
JavaScript.
