// "Try an example" queries (CLAUDE.md §10), written from scratch for this project. Ordered from
// simple to complex. The first one is deliberately messy and is what a new visitor sees first.
export interface Example {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

export const EXAMPLES: readonly Example[] = [
  {
    id: 'messy',
    label: 'Messy one-liner',
    text: 'index=web sourcetype=access_combined status>=500   |stats count by host,status|   sort - count |head 10',
  },
  {
    id: 'stats',
    label: 'Errors per hour by service',
    text: 'index=app_logs level=ERROR earliest=-24h@h latest=now | eval service=lower(service) | bin _time span=1h | stats count AS errors, dc(user_id) AS users_hit BY _time, service | where errors > 20 | sort - errors',
  },
  {
    id: 'case',
    label: 'Response-time buckets with case()',
    text: 'index=web sourcetype=access_combined | eval bucket=case(response_ms<200, "fast", response_ms<1000, "ok", response_ms<5000, "slow", true(), "very slow"), is_error=if(status>=500, 1, 0) | stats count AS requests, sum(is_error) AS errors, avg(response_ms) AS avg_ms BY bucket, uri_path | eval error_rate=round(errors/requests*100, 2)',
  },
  {
    id: 'subsearch',
    label: 'tstats with a subsearch',
    text: '| tstats count AS logins from datamodel=Authentication where Authentication.action=failure by Authentication.user, Authentication.src | rename Authentication.* AS * | search [| inputlookup watched_users.csv | fields user] | where logins > 5 | `notify_team("auth")`',
  },
];
