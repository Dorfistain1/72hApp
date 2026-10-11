# Needs are matched on the phone and confirmed by the Citizen

Guidance often depends on who the Citizen is: someone who cannot walk to the water point, a parent of a small child, someone who cannot read small print. The Citizen Profile alone does not cover this: it is free text, and the Assistant may only use it to choose, order and word card steps, never to add guidance. So Authors write the special-case guidance themselves, as Needs: a Need is a named kind of situation (e.g. limited mobility), and each Knowledge Card may hold its own text for each Need. That text is hidden unless the Citizen has the Need.

Whether the Citizen has a Need is decided once, not per answer. When the Citizen saves About Me, the app compares the profile with each Need's description using the embedding model (ADR-0004) and pre-ticks the Needs that match in a "My needs" list; the Citizen confirms or changes the ticks. Afterwards it is deterministic: when an answer uses a card that has text for a confirmed Need, that text is added to the card content the Assistant gets, in both engines, and in the Tips reader it is shown as a section of the card. Needs the Citizen has not confirmed are never sent.

A Need's description is written as several short example profiles ("je mi 80", "chodím o holi", "jsem po operaci kyčle"), not as a definition, and a profile matches a Need by its best similarity to any of them: a definition like "limited mobility" is far in meaning from "je mi 80", which is exactly the implied case Needs are for. The threshold is tuned with Personas in Test Runs.

## Considered Options

- **The Assistant decides per answer whether a Need applies**: rejected; the models are 1.5–2B and do not reliably infer "80 years old, so maybe limited mobility", it adds work to every answer, the Citizen cannot see or correct the decision, and the Tips-only tier has no model at all.
- **One global text per Need, cards only tagged**: rejected; what limited mobility means differs for every card (water, evacuation, cold).
- **Authors write "## If you have limited mobility" sections and the instructions tell the model when to use them**: works without code, but relies on the model to follow the instruction; kept only as what Authors can do until Needs exist.
- **Needs also steer card search**: rejected; retrieval stays driven by the question, as it is for the Citizen Profile (a long profile pulls in the wrong cards).

## Consequences

- The snapshot gains Needs (name per language, description) and per-card Need texts per language: snapshot format 2.
- Any Author creates a Need and attaches it to cards; only Publishers rename, merge or delete one, since that changes every card that uses it.
- The "My needs" list appears in every tier. On the Tips-only tier, which downloads no embedding model, nothing is pre-ticked; the Citizen ticks by hand.
- Re-matching after the profile is edited only suggests new Needs; it never unticks one the Citizen confirmed. The About Me switch turns the profile and the Needs off together. Both stay only on the phone.
- The Assistant still answers only from Knowledge Cards: every Need text is written and vetted by Authors like the rest of the card.
