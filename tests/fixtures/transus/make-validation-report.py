"""Writes validation-report.pdf: a synthetic Transus validation report.

Same build as the real one (Microsoft Reporting Services): a Flate-compressed
content stream, WinAnsi strings drawn with Tj, every field in its own clipped
cell, a long text wrapped over two Tj lines. All values are made up.
Run: python3 make-validation-report.py
"""
import zlib

def cell(x, y, w, lines, font='F3'):
    out = [f'q {x-0.02:.3f} {y-14:.3f} {w:.3f} 24.346 re W n']
    for i, t in enumerate(lines):
        t = t.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
        out.append(f'BT /{font} 8 Tf 0 0 0 rg 382.782 TL {x:.3f} {y-9.72*i:.3f} Td ({t}) Tj T* ET')
    out.append('Q')
    return out

c = ['', 'q 0 28.346 595.276 742.677 re W n']
c += cell(27.648, 743.952, 328.0, ['Validation report'])
y = 617.376
errors = [
    (["The value '1234567890' in field 'GTIN' is not a valid GTIN. The value must have a length of 8, ", '12, 13 of 14 digits.'],
     ["The error is in record  3 of the 'Article data'. The field 'GTIN' is on line number 41 of the file. The component ", "name of this field is 'GTIN'."]),
    (["The value '9600001' in field 'Order number' is not a known order number."],
     ["The error is in record  1 of the 'Header data'. The field 'Order number' is on line number 7 of the file."]),
]
for n, (msg, det) in enumerate(errors, 1):
    c += cell(34.272, y, 71.0, ['Error number:']) + cell(116.064, y, 68.0, [str(n)])
    c += cell(34.272, y - 29.52, 71.0, ['Error message:']) + cell(116.064, y - 29.52, 442.0, msg, 'F4')
    c += cell(34.272, y - 59.184, 71.0, ['Error details:']) + cell(116.064, y - 59.184, 442.0, det)
    y -= 100.224
# Header fields come last in the stream, as in the real report.
for (lx, vx, yy, label, val) in [(28.4, 122.76, 694.2, 'Message ID:', '0'),
                                 (28.4, 122.76, 679.08, 'Message type:', 'Despatch advice'),
                                 (28.4, 122.76, 662.808, 'Document number:', 'DESADV9001'),
                                 (28.4, 122.76, 646.5, 'Status:', 'Message rejected'),
                                 (300.0, 390.0, 710.0, 'Sender:', 'Supplier Alfa')]:
    c += cell(lx, yy, 84.0, [label]) + cell(vx, yy, 149.0, [val])
c.append('Q')
content = zlib.compress('\n'.join(c).encode('latin-1'))

objs = [
    b'<< /Type /Catalog /Pages 2 0 R >>',
    b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.276 841.89] /Contents 4 0 R /Resources << /Font << /F3 5 0 R /F4 5 0 R >> >> >>',
    b'<< /Length %d /Filter /FlateDecode >> stream \r\n' % len(content) + content + b'\r\nendstream',
    b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
]
pdf = b'%PDF-1.3\r\n'
offs = []
for i, o in enumerate(objs, 1):
    offs.append(len(pdf))
    pdf += b'%d 0 obj\r\n' % i + o + b'\r\nendobj\r\n'
xref = len(pdf)
pdf += b'xref\r\n0 %d\r\n0000000000 65535 f\r\n' % (len(objs) + 1)
pdf += b''.join(b'%010d 00000 n\r\n' % o for o in offs)
pdf += b'trailer << /Size %d /Root 1 0 R >>\r\nstartxref\r\n%d\r\n%%%%EOF\r\n' % (len(objs) + 1, xref)
open('validation-report.pdf', 'wb').write(pdf)
