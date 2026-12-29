#!/usr/bin/env python3
"""Generate only deterministic synthetic local raster/malformed test inputs.
Uses Python standard library; JPEG/WebP/GIF constants were generated from
solid-color 8x6 synthetic pixels, not downloaded photographs.
"""
import base64,json,pathlib,struct,sys,zlib
out=pathlib.Path(sys.argv[1]); assert not out.exists(),'fresh fixture destination required';out.mkdir()
def chunk(t,x):
    return struct.pack('>I',len(x))+t+x+struct.pack('>I',zlib.crc32(t+x)&0xffffffff)
def png(w,h,rgb=(17,90,177),metadata=None,animated=False,stripes=False):
    # Exact deterministic RGB rows; no extra image library required.
    head=chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))
    tag=chunk(b'tEXt',b'Comment\0'+metadata.encode()) if metadata else b''
    frame=chunk(b'acTL',struct.pack('>II',2,0)) if animated else b''
    row=bytes(rgb)*w
    if stripes:row=bytes(rgb)*(w//2)+bytes((220,30,140))*(w-w//2)
    return b'\x89PNG\r\n\x1a\n'+head+tag+frame+chunk(b'IDAT',zlib.compress((b'\0'+row)*h,9))+chunk(b'IEND',b'')
files={
 'primary.png':png(1440,960,metadata='GUARD SYNTHETIC PRIVATE COMMENT A',stripes=True),
 'duplicate.png':png(1440,960,metadata='GUARD SYNTHETIC PRIVATE COMMENT B',stripes=True),
 'collision-a.png':png(640,320,rgb=(80,140,60)),
 'collision-b.png':png(960,480,rgb=(80,140,60)),
 'private.png':png(48,32,rgb=(230,145,50)),
 'oversize-dimension.png':png(4097,1),
 'valid-boundary.png':png(4096,1),
 'malformed.png':b'\x89PNG\r\n\x1a\n'+b'not a real image',
 'apng.png':png(8,6,animated=True),
 'svg.svg':b'<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"><rect width="8" height="6"/></svg>',
 'html.png':b'<!doctype html><p>synthetic HTML, not raster</p>',
 'too-large.png':b'x'*(8*1024*1024+1),
}
constants={
 'photo.jpg':'/9j/4AAQSkZJRgABAQAAAQABAAD/4QAWRXhpZgAATU0AKgAAAAgAAAAAAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDjaKKK+yPmD//Z',
 'static.webp':'UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoIAAYAAUAmJaACdLoB+AADsAD+8ql//UGfE2eJs+e3/82BXNc+5oAA',
 'animated.gif':'R0lGODlhCAAGAIEAABFasQAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAACAAGAAAIDgABCBxIsKDBgwgTDgwIACH5BAEKAAEALAAAAAAIAAYAgdwejAAAAAAAAAAAAAgOAAEIHEiwoMGDCBMODAgAOw==',
 'animated.webp':'UklGRsIAAABXRUJQVlA4WAoAAAACAAAABwAABQAAQU5JTQYAAAAAAAAAAABBTk1GSAAAAAAAAAAAAAcAAAUAAGQAAAJWUDggMAAAADABAJ0BKggABgABQCYloAADcAD+8ql///qDP/9Js//pNnz2///mwP/bz/wR5aAAAEFOTUZGAAAAAAAAAAAABwAABQAAZAAAAFZQOCAuAAAANAEAnQEqCAAGAAAAJiWgAANwAP7udn//an72fhP0H//3sF//uwX/+7Bf62AAAA==',
}
files.update({k:base64.b64decode(v) for k,v in constants.items()})
for n in range(1,13):files[f'pager-{n:02}.png']=png(16,12,rgb=(n*10,120,240-n))
for k,v in files.items():(out/k).write_bytes(v)
print('Prepared deterministic synthetic managed media input fixtures (no external files).')
