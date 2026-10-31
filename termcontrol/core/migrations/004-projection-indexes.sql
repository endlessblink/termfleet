CREATE INDEX states_current ON states(state,entry);
CREATE INDEX entries_related ON entries(relates_to,ordinal);
CREATE INDEX entries_projection ON entries(conversation,kind,ordinal);
