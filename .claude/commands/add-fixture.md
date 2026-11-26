Add a formatter test case for: $ARGUMENTS

1. Anonymise the query first: replace real index names, hosts, IPs, usernames and domains with neutral placeholders.
2. Pick a short kebab-case NAME describing what it tests.
3. Create `tests/fixtures/NAME.spl` (the input exactly as given, after anonymising).
4. Write `tests/fixtures/NAME.formatted.spl` by hand according to `docs/style-guide.md`. Do NOT generate it by running
   the formatter: the expected output must be independent of the code under test.
5. Run the tests. If it fails, report whether the formatter or the expected output looks wrong, and why. Don't change
   formatter code in this command.
