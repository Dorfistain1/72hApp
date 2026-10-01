an AI for people when blackout -- a 72h plan.
- fork googles edge gallery and use some local model (cant have internet demand on blackout)
- strip of useless stuff, only use it for UI, model running and download
- bundle in system prompt and skills (+ assets like img of how to cpr)

development
- is a team project - other team members are making the skills
- app is full ofline on its own, but needs server access for dev mode
- host server on firebase for development -- skill devs use it as a text editor (withi stripped, easy to use, version of git -- so everyone work on one thing) and on their app they can reload to pull any changes

things it should do
- detect hardware and reccomend model (cant run gemma4 on grandmas old nokia) -- default to gemma3 or qwen
- add option to write info about yourself so the AI can answer to your exact situation
- since skill devs are not from IT the editor needs to be easy to use (similar to google docs i guess) and also include manual