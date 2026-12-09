#!/usr/bin/env python3
"""Build the compact IP→country tables the API uses for anonymous visitor statistics.

Source: DB-IP "IP to Country Lite" (https://db-ip.com/db/lite.php), licensed CC BY 4.0.
Refresh monthly-ish:  python3 tools/build_geoip.py            (downloads the current month)
                      python3 tools/build_geoip.py file.csv.gz (uses a local copy)

Output (public/api/lib/geoip/, not web-readable):
  ipv4.bin  records of 4-byte big-endian range start + 2-byte ISO country code
Records are sorted and cover the whole address space; adjacent ranges with the same
country are merged. "ZZ" marks reserved / unknown space.
bibleqt.org has no IPv6 (AAAA) address, so only the IPv4 table is built.
"""
import datetime
import gzip
import io
import ipaddress
import os
import sys
import urllib.request

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'api', 'lib', 'geoip')


def open_source(argv):
    if len(argv) > 1:
        return open(argv[1], 'rb'), os.path.basename(argv[1])
    today = datetime.date.today()
    for d in (today, today.replace(day=1) - datetime.timedelta(days=1)):
        name = f'dbip-country-lite-{d:%Y-%m}.csv.gz'
        try:
            data = urllib.request.urlopen(f'https://download.db-ip.com/free/{name}', timeout=60).read()
            return io.BytesIO(data), name
        except Exception as e:  # current month may not be published yet
            print(f'{name}: {e}', file=sys.stderr)
    sys.exit('Could not download the DB-IP country lite file.')


def build(rows, width):
    out, expect = [], 0
    for start, end, cc in rows:
        if start > expect:  # gap → unknown
            out.append([expect, 'ZZ'])
        if out and out[-1][1] == cc:
            pass
        else:
            out.append([start, cc])
        expect = end + 1
    if expect < (1 << (width * 8)):
        out.append([expect, 'ZZ'])
    merged = []
    for start, cc in out:
        if merged and merged[-1][1] == cc:
            continue
        merged.append((start, cc))
    return b''.join(s.to_bytes(width, 'big') + cc.encode('ascii') for s, cc in merged), len(merged)


def main():
    fh, name = open_source(sys.argv)
    v4 = []
    with gzip.open(fh, 'rt', encoding='ascii') as f:
        for line in f:
            a, b, cc = line.strip().split(',')
            cc = cc.upper() if len(cc) == 2 and cc.isalpha() else 'ZZ'
            lo, hi = ipaddress.ip_address(a), ipaddress.ip_address(b)
            if lo.version == 4:
                v4.append((int(lo), int(hi), cc))
    v4.sort()
    os.makedirs(OUT, exist_ok=True)
    for fname, rows, width in (('ipv4.bin', v4, 4),):
        blob, n = build(rows, width)
        with open(os.path.join(OUT, fname), 'wb') as f:
            f.write(blob)
        print(f'{fname}: {n} ranges, {len(blob):,} bytes')
    with open(os.path.join(OUT, 'SOURCE.txt'), 'w') as f:
        f.write(f'Built from {name}\nIP Geolocation by DB-IP (https://db-ip.com), licensed CC BY 4.0.\n')


if __name__ == '__main__':
    main()
