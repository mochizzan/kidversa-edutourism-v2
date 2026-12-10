Child: {{ChildName}}, age {{ChildAge}} years.
Program: {{ProgramName}}. Topic: {{TopicName}}.

Observation records, one line per activity:
{{Assessments}}

Each line is an INTERNAL record: the activity name, an explicit 0–3 level (0 = Belum, 1 = Mulai, 2 = Bisa, 3 = Mandiri), and the facilitator's note. A dash means no note was written. These numbers and labels are signals for your judgment, never words to repeat or quote.

Candidate missions for this program and topic (the ONLY missions you may choose from):
{{MissionBank}}

Task: choose the missions that would best support this child's continued exploration of this topic. Use the observation records to judge which missions fit; a lower level simply means a child who is still learning and needs a gentle next step, not a child who failed. Give each chosen mission an independent probability from 0 to 100 expressing how suitable it is for this child — probabilities do not need to add up to 100.

Hard output rules:
- Return ONLY a strict JSON array, with no markdown fence, no prose, no label, no explanation, no trailing comment.
- The array has AT MOST 4 objects. Return an empty array if none fit.
- Every object has EXACTLY two keys: "id" (the integer ID copied verbatim from the candidate list) and "probability" (an INTEGER from 0 to 100). No strings, no decimals, no extra keys.
- Every "id" MUST be one of the IDs in the candidate list above. Never invent, rename, or reorder an ID from that list.
- Do not repeat an ID. Sort nothing; the server sorts and saves the picks.

Example of the required output shape (replace with your own choices from the candidate list): [{"id":12,"probability":85},{"id":7,"probability":60}]
