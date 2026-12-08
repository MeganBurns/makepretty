import { tokenize } from '@makepretty/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { redact } from './redact.js';

const RUNS = Number(process.env.FUZZ_RUNS ?? 100);

const unchanged = (text: string): void => {
  expect(redact(text), text).toEqual({ text, changes: [] });
};

describe('redact: IPv4', () => {
  it('replaces addresses with documentation-range placeholders, consistently', () => {
    const r = redact('src_ip=10.1.2.3 OR dest_ip=172.16.0.1 OR src_ip=10.1.2.3');
    expect(r.text).toBe('src_ip=192.0.2.1 OR dest_ip=192.0.2.2 OR src_ip=192.0.2.1');
    expect(r.changes).toEqual([
      { kind: 'ipv4', original: '10.1.2.3', replacement: '192.0.2.1', count: 2 },
      { kind: 'ipv4', original: '172.16.0.1', replacement: '192.0.2.2', count: 1 },
    ]);
  });

  it('keeps CIDR suffixes, ports and surrounding punctuation', () => {
    expect(redact('cidrmatch("10.0.0.0/8", ip)').text).toBe('cidrmatch("192.0.2.1/8", ip)');
    expect(redact('dest=10.0.0.1:8443').text).toBe('dest=192.0.2.1:8443');
    expect(redact('(10.0.0.1,10.0.0.2)').text).toBe('(192.0.2.1,192.0.2.2)');
    expect(redact('range 10.0.0.1-10.0.0.9').text).toBe('range 192.0.2.1-192.0.2.2');
    expect(redact('255.255.255.255 0.0.0.0').text).toBe('192.0.2.1 192.0.2.2');
  });

  it('finds addresses at the very start and end', () => {
    expect(redact('1.2.3.4').text).toBe('192.0.2.1');
  });

  it('never matches numbers that are not addresses', () => {
    for (const text of [
      '1.2.3.4.5',
      'version=1.2.3.4.5.6',
      '10.0.0.256',
      '300.1.1.1',
      '1.2.3',
      '3.14',
      'v1.2.3.4',
      '1.2.3.4a',
      'a1.2.3.4',
      '_1.2.3.4',
      '1.2.3.4_x',
      '1234.1.1.1',
      '1.1.1.1234',
      '.1.2.3.4',
      '1..2.3.4',
      '_time>1700000000.123',
      'eval x=1.5*2.25',
      'where bytes>1024.0',
      'earliest=-24h@h latest=now',
      'tstats count where 10.0',
    ]) {
      unchanged(text);
    }
  });

  it('leaves documentation-range addresses alone, and never reuses one already in the search', () => {
    expect(redact('192.0.2.7 198.51.100.1 203.0.113.9')).toEqual({
      text: '192.0.2.7 198.51.100.1 203.0.113.9',
      changes: [],
    });
    expect(redact('x=192.0.2.1 y=10.0.0.1').text).toBe('x=192.0.2.1 y=192.0.2.2');
  });

  it('moves on to the next documentation range, then to named placeholders', () => {
    const ips = Array.from({ length: 800 }, (_, i) => `10.${Math.floor(i / 256)}.${i % 256}.1`);
    const out = redact(ips.join(' ')).text.split(' ');
    expect(out[0]).toBe('192.0.2.1');
    expect(out[253]).toBe('192.0.2.254');
    expect(out[254]).toBe('198.51.100.1');
    expect(out[508]).toBe('203.0.113.1');
    expect(out[762]).toBe('REDACTED_IP_763');
    expect(new Set(out).size).toBe(800);
  });
});

describe('redact: IPv6', () => {
  it('replaces full and compressed addresses', () => {
    expect(redact('src=fe80::1ff:fe23:4567:890a dest=2606:4700:4700:0:0:0:0:1111').text).toBe(
      'src=2001:db8::1 dest=2001:db8::2',
    );
    expect(redact('ip=::1').text).toBe('ip=2001:db8::1');
    expect(redact('ip=::ffff:10.0.0.1').text).toBe('ip=2001:db8::1');
    expect(redact('a=FE80::1 b=fe80::1').text).toBe('a=2001:db8::1 b=2001:db8::1');
  });

  it('leaves 2001:db8:: addresses alone', () => {
    unchanged('ip=2001:db8::5');
    unchanged('ip=2001:0db8:0:0:0:0:0:1');
  });

  it('never matches times, MAC addresses, or :: inside names', () => {
    for (const text of [
      '12:30:45',
      'time="2024-01-01T12:30:45"',
      'mac=00:1a:2b:3c:4d:5e',
      'sourcetype=WinEventLog::Security',
      'x=a::b::c',
      'x=::',
      'x=1:2:3:4:5:6:7:8:9',
      'x=fe80::1:',
      'x=fe80::12345',
      'x=::ffff:10.0.0.256',
      'x=::1.2.3.4:1',
      'x=fe80::1g',
    ]) {
      unchanged(text);
    }
  });
});

describe('redact: long literals', () => {
  it('replaces long quoted strings, numbering distinct values', () => {
    const r = redact(
      'search user="alice.smith@example.com" OR user="bob.jones@example.org" OR user="alice.smith@example.com" host="short"',
    );
    expect(r.text).toBe(
      'search user="REDACTED_1" OR user="REDACTED_2" OR user="REDACTED_1" host="short"',
    );
    expect(r.changes).toEqual([
      {
        kind: 'literal',
        original: '"alice.smith@example.com"',
        replacement: '"REDACTED_1"',
        count: 2,
      },
      {
        kind: 'literal',
        original: '"bob.jones@example.org"',
        replacement: '"REDACTED_2"',
        count: 1,
      },
    ]);
  });

  it('counts the content length, not the quotes', () => {
    unchanged(`x="${'a'.repeat(19)}"`);
    expect(redact(`x="${'a'.repeat(20)}"`).text).toBe('x="REDACTED_1"');
  });

  it('keeps strings in rex and regex commands, also in subsearches', () => {
    const pattern = '"(?<user>[^@]+)@(?<domain>\\S+)"';
    unchanged(`index=mail | rex field=from ${pattern}`);
    unchanged(`index=mail | REGEX _raw=${pattern}`);
    unchanged(`index=a [ search index=b | rex ${pattern} ]`);
    expect(redact(`index=a [ | rex ${pattern} ] | eval x="${'z'.repeat(25)}"`).text).toBe(
      `index=a [ | rex ${pattern} ] | eval x="REDACTED_1"`,
    );
    // The first command of the search: a quoted term.
    expect(redact(`"${'q'.repeat(25)}" | rex ${pattern}`).text).toBe(
      `"REDACTED_1" | rex ${pattern}`,
    );
  });

  it('skips unclosed strings and avoids placeholder names already in the search', () => {
    unchanged(`x="${'a'.repeat(30)}`);
    unchanged(`x="${'a'.repeat(30)}\\"`);
    expect(redact(`a="REDACTED_1" b="${'c'.repeat(25)}"`).text).toBe(
      'a="REDACTED_1" b="REDACTED_2"',
    );
  });

  it('never redacts an IP inside a redacted literal twice', () => {
    const r = redact('x="connection from 10.0.0.1 refused" y=10.0.0.1');
    expect(r.text).toBe('x="REDACTED_1" y=192.0.2.1');
    expect(r.changes.map((c) => c.kind)).toEqual(['literal', 'ipv4']);
  });

  it('redacts IPs in short strings, comments and macros', () => {
    expect(redact('x="10.0.0.1" ```from 10.0.0.2``` `m(10.0.0.3)`').text).toBe(
      'x="192.0.2.1" ```from 192.0.2.2``` `m(192.0.2.3)`',
    );
  });
});

describe('redact: properties', () => {
  const pieces = fc.constantFrom(
    'index=web ',
    '| stats count by src_ip ',
    'src=10.0.0.1 ',
    'dst=172.16.5.4 ',
    'ip=fe80::1 ',
    'v=1.2.3.4.5 ',
    't=12:30:45 ',
    'user="someone.long@example.com" ',
    'h="short" ',
    '| rex "(?<x>\\d+)somewhat long pattern" ',
    '[ search 192.168.1.1 ] ',
  );
  const spl = fc.array(pieces, { maxLength: 30 }).map((p) => p.join(''));

  it('keeps the structure of the search (pipes, brackets, strings, comments, macros)', () => {
    // Word/number types may differ (fe80::1 → 2001:db8::1 starts with a digit); structure may not.
    const STRUCTURAL = new Set([
      'PIPE',
      'LBRACKET',
      'RBRACKET',
      'LPAREN',
      'RPAREN',
      'COMMA',
      'STRING',
      'MACRO',
      'COMMENT',
      'NEWLINE',
    ]);
    fc.assert(
      fc.property(spl, (text) => {
        const types = (s: string) =>
          tokenize(s)
            .map((t) => t.type)
            .filter((t) => STRUCTURAL.has(t));
        expect(types(redact(text).text)).toEqual(types(text));
      }),
      { numRuns: RUNS },
    );
  });

  it('is idempotent: redacting redacted text changes nothing', () => {
    fc.assert(
      fc.property(spl, (text) => {
        const once = redact(text).text;
        expect(redact(once)).toEqual({ text: once, changes: [] });
      }),
      { numRuns: RUNS },
    );
  });

  it('never throws, on any string', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (text) => {
        expect(typeof redact(text).text).toBe('string');
      }),
      { numRuns: RUNS },
    );
  });

  it('runs in linear time on long runs of address-like characters', () => {
    for (const text of [
      '1.'.repeat(50_000),
      ':1'.repeat(50_000),
      'a:'.repeat(50_000),
      '1.1.1.1.'.repeat(12_000),
    ]) {
      const t0 = performance.now();
      redact(text);
      expect(performance.now() - t0).toBeLessThan(1_000);
    }
  });
});
