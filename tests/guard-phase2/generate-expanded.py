#!/usr/bin/env python3
"""Create independently hashed inert rejection corpus from *actual* Gutenberg outputs.
No handwritten positive serialization, no external fetch or HTML execution.
"""
from pathlib import Path
import argparse, hashlib, json, re


def sha(b): return hashlib.sha256(b).hexdigest()
def mutate_once(body, old, new):
    assert body.count(old)==1, f'Expected one actual fixture marker: {old}'
    return body.replace(old,new,1)


def main():
    p=argparse.ArgumentParser(); p.add_argument('--expanded',required=True,type=Path); p.add_argument('--columns',required=True,type=Path); p.add_argument('--empty',required=True,type=Path); p.add_argument('--edited',type=Path); p.add_argument('--out',type=Path,default=Path(__file__).parent/'fixtures'/'expanded'); a=p.parse_args()
    b=a.expanded.read_bytes(); c=a.columns.read_bytes(); e=a.empty.read_bytes(); body=b.decode(); cols=c.decode(); empty=e.decode()
    types=sorted(set(re.findall(r'<!-- wp:([a-z][a-z-]+)', body)))
    assert types==sorted(['group','heading','paragraph','list','list-item','buttons','button','columns','column','image','quote','separator','spacer']), types
    assert 'style="flex-basis:50%"' in cols and '<p></p>' in empty
    cases={
        'button-javascript': (body, 'href="/services"', 'href="javascript:void(0)"', 'disallowed active scheme; inert no-op'),
        'button-encoded-javascript': (body, 'href="/services"','href="java&#x73;cript:void(0)"','encoded unsafe URL'),
        'button-control-url': (body,'href="/services"','href="java&#10;script:void(0)"','encoded control in URL'),
        'button-data-url': (body,'href="/services"','href="data:text/plain,GUARD_INERT"','unapproved data scheme'),
        'button-protocol-relative': (body,'href="/services"','href="//example.invalid/guard"','unapproved protocol-relative host'),
        'button-path-traversal': (body,'href="/services"','href="/services/../guard"','ambiguous traversal path'),
        'button-external-url': (body,'href="/services"','href="https://example.invalid/guard"','2A button target must be site-relative; reserved invalid host never fetched'),
        'button-query': (body,'href="/services"','href="/services?guard=1"','query not in approved button route grammar'),
        'button-fragment': (body,'href="/services"','href="/services#guard"','fragment not in approved button route grammar'),
        'button-percent': (body,'href="/services"','href="/services%2fguard"','encoded route delimiter not supported'),
        'button-reserved-admin': (body,'href="/services"','href="/admin"','not an allowed public route target'),
        'button-event': (body,'href="/services"','href="/services" onclick="void(0)"','unapproved event attribute'),
        'list-event': (body,'<li>First item</li>','<li onmouseover="void(0)">First item</li>','unapproved list-item event attribute'),
        'quote-cite-event': (body,'<cite>Kern sample</cite>','<cite onclick="void(0)">Kern sample</cite>','unapproved cite event attribute'),
        'quote-unknown-raw-element': (body,'<cite>Kern sample</cite>','<cite>Kern sample<script type="text/plain">GUARD_INERT</script></cite>','unsupported inert script-shaped element'),
        'separator-event': (body,'<hr class="wp-block-separator has-alpha-channel-opacity"/>','<hr class="wp-block-separator has-alpha-channel-opacity" onclick="void(0)"/>','unapproved separator event attribute'),
        'spacer-inline-css': (body,'style="height:48px"','style="height:48px;background-image:url(https://example.invalid/guard)"','arbitrary CSS and unapproved asset reference; never fetched'),
        'spacer-attribute-style-mismatch': (body,'style="height:48px"','style="height:49px"','declared spacer size and static markup disagree'),
        'spacer-unsafe-attribute': (body,'{"height":"48px"}','{"height":"url(https://example.invalid/guard)"}','invalid height token'),
        'list-mismatched-close': (body,'<!-- /wp:button --></div>','<!-- /wp:paragraph --></div>','mismatched closing delimiter within supported structure'),
        'list-invalid-child': (body,'<!-- wp:list-item -->\n<li>First item</li>\n<!-- /wp:list-item -->','<!-- wp:paragraph -->\n<p>First item</p>\n<!-- /wp:paragraph -->','list cannot contain bare paragraph child'),
        'unsupported-block-appended': (body,'<!-- /wp:spacer --></div>','<!-- /wp:spacer -->\n<!-- wp:html -->\n<div>GUARD_INERT</div>\n<!-- /wp:html --></div>','unsupported registered type in group'),
    }
    # Exact actual 50% columns variant contains two identical style tokens. Mutate
    # only one *complete* opener/next paragraph span to preserve one locus.
    old='<!-- wp:column {"width":"50%"} -->\n<div class="wp-block-column" style="flex-basis:50%"><!-- wp:paragraph -->\n<p>First half</p>'
    cases['column-style-mismatch']=(cols,old,old.replace('flex-basis:50%','flex-basis:51%'),'declared column width and markup disagree')
    cases['column-arbitrary-css']=(cols,old,old.replace('flex-basis:50%','flex-basis:50%;color:red'),'unsupported column inline CSS beyond width token')
    cases['column-url-css']=(cols,old,old.replace('flex-basis:50%','flex-basis:url(https://example.invalid/guard)'),'unapproved CSS URL; never fetched')
    cases['column-sum-not100']=(cols,old,old.replace('50%','40%'),'explicit column widths must sum to 100%')
    cases['column-width-zero']=(cols,old,old.replace('50%','0%'),'column width below integer bounds')
    cases['column-width-over100']=(cols,old,old.replace('50%','101%'),'column width above integer bounds')
    cases['column-mixed-default-explicit']=(cols,old,old.replace(' {"width":"50%"}','').replace(' style="flex-basis:50%"',''),'cannot mix explicit/default widths')
    spacer='<!-- wp:spacer {"height":"48px"} -->\n<div style="height:48px" aria-hidden="true" class="wp-block-spacer"></div>'
    cases['spacer-size-over256']=(body,spacer,spacer.replace('48px','257px'),'spacer height exceeds 256px token max')
    cases['spacer-size-negative']=(body,spacer,spacer.replace('48px','-1px'),'negative spacer height rejected')
    cases['spacer-aria-hidden-mismatch']=(body,spacer,spacer.replace('aria-hidden="true"','aria-hidden="false"'),'stock spacer required aria-hidden markup')
    cases['quote-nonparagraph-child']=(body,'<!-- wp:paragraph -->\n<p>Build for people and <em>keep it simple</em>.</p>\n<!-- /wp:paragraph -->','<!-- wp:heading -->\n<h2 class="wp-block-heading">Guard quote heading</h2>\n<!-- /wp:heading -->','quote may contain only paragraph children')
    cases['standalone-list-item']=(body,'<!-- /wp:spacer --></div>','<!-- /wp:spacer -->\n<!-- wp:list-item -->\n<li>Guard li</li>\n<!-- /wp:list-item --></div>','list-item must have list parent')
    cases['standalone-button']=(body,'<!-- /wp:spacer --></div>','<!-- /wp:spacer -->\n<!-- wp:button -->\n<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="/services">Guard button</a></div>\n<!-- /wp:button --></div>','button must have buttons parent')
    cases['standalone-column']=(body,'<!-- /wp:spacer --></div>','<!-- /wp:spacer -->\n<!-- wp:column -->\n<div class="wp-block-column"><!-- wp:paragraph -->\n<p>Guard column</p>\n<!-- /wp:paragraph --></div>\n<!-- /wp:column --></div>','column must have columns parent')
    a.out.mkdir(parents=True,exist_ok=True); (a.out/'reject').mkdir(exist_ok=True)
    manifest={'version':1, 'origin':'Actual pinned Gutenberg serialize() outputs provided by Quill; exact bytes, no synthetic positive hand markup.', 'positive':[], 'reject':[], 'canonical_recovery':None}
    positives=[('all-blocks.html',b,'13 registered types; group/list nesting, local buttons, quote/cite, columns, separator/spacer'),('columns-50.html',c,'Actual explicit 50% column width variant'),('empty-paragraph.html',e,'Actual empty paragraph serialization')]
    if a.edited:
        edited=a.edited.read_bytes();assert b'First item Quill edit!' in edited and b'Inserted item' in edited and b'Explore services now' in edited
        positives.append(('edited-blocks.html',edited,'Actual browser edited nested list, button, quote and clipboard result from Quill'))
    for name,source,note in positives:
        (a.out/name).write_bytes(source);manifest['positive'].append({'path':name,'sha256':sha(source),'bytes':len(source),'description':note})
    recovery=b' \n'+b+b'\n '
    (a.out/'noncanonical-whitespace.html').write_bytes(recovery);manifest['canonical_recovery']={'path':'noncanonical-whitespace.html','sha256':sha(recovery),'expected':'Reject at API OR explicit supported recovery with original immutable bytes, no silent data loss. Do not mark canonical parity proven solely by safe renderer.'}
    for name,(original,old,new,description) in cases.items():
        modified=mutate_once(original,old,new).encode(); assert modified.decode()!=original
        filename=f'reject/{name}.html';(a.out/filename).write_bytes(modified);manifest['reject'].append({'id':name,'path':filename,'sha256':sha(modified),'description':description,'expected_status':422})
    (a.out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');print(f'{len(manifest["positive"])} actual positive fixtures; {len(manifest["reject"])} inert rejection variants; 1 canonical recovery probe')

if __name__=='__main__':main()
