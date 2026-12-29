#!/usr/bin/env python3
"""Generate original synthetic raster test inputs; never commit binary output."""
import pathlib, sys
from PIL import Image, ImageDraw
root=pathlib.Path(sys.argv[1])
root.mkdir(parents=True, exist_ok=True)
if any(root.iterdir()): raise SystemExit("Use an empty disposable fixture directory.")
for ext, fmt, color in [('png','PNG',(225,180,65)),('jpg','JPEG',(38,85,129)),('webp','WEBP',(45,124,82))]:
    size=(1600,800) if ext=='png' else (320,160)
    image=Image.new('RGB',size,'#f1eee5')
    d=ImageDraw.Draw(image)
    w,h=size
    d.ellipse((w//6,h//6,w*5//6,h*5//6),fill=color)
    image.save(root/f'original.{ext}',format=fmt)
    if ext=='png':
        for width in [320,768,1280]:
            image.resize((width,width//2)).save(root/f'rendition-{width}.{ext}',format=fmt)
