#!/usr/bin/env python3
"""Real paged directory HTTP exercise. Disposable seed; no mock/backend bypass.
Does not publish 125 rows: the Phase 2A 100-item release limit remains separate.
A small explicit live subset is published to test lifecycle filters.
"""
import importlib.util,json,os,sys,uuid
from pathlib import Path
from urllib.parse import urlencode
HERE=Path(__file__).parent
SPEC=json.loads((HERE/'fixtures/scenario.json').read_text())
spec=importlib.util.spec_from_file_location('guard_v2a',HERE.parent/'guard-phase2/http-phase2.py')
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
D=SPEC['directory']


def directory(s,params):
    r=s.request('/api/v1/content?'+urlencode(params));v=h.result_json(r,200,'actual directory response')
    h.check('directory response private no-store','no-store' in r[1].get('Cache-Control',''))
    pg=v['pagination'];items=v['items'];assert isinstance(items,list)
    h.check('directory bounded row count',len(items)<=pg['per_page'])
    return items,pg


def make_fixture(editor):
    rows=[]
    found,pg=directory(editor,{'type':'page','q':D['prefix'].lstrip('/'),'page':1,'per_page':10})
    assert pg['total']==0, 'Fresh directory seed required'
    for i in range(1,D['count']+1):
        title=D['duplicate_title'] if i%D['duplicate_title_every']==0 else D['title_prefix']+f'{i:03d}'
        if i==7:title+=' literal % and _'
        row=h.result_json(h.create(editor,{'type':'page','title':title,'path':D['prefix']+f'{i:03d}','fields':{}},D['body']),201,'create synthetic page '+str(i))
        h.check('new row immutable draft, never live',row['path']==D['prefix']+f'{i:03d}' and row['title']==title and row['published_revision_id'] is None and row['draft']['body']==D['body'])
        rows.append(row)
    h.check('all synthetic rows have unique content/revision identities',len({r['id'] for r in rows})==len(rows) and len({r['draft']['id'] for r in rows})==len(rows))
    return rows


def paged(s,rows,sort='title',direction='asc',size=25,**filters):
    expected=sorted(rows,key=lambda x:(x[sort],x['id']),reverse=direction=='desc')
    seen=[];last=max(1,(len(expected)+size-1)//size)
    base={'type':'page','q':D['prefix'].lstrip('/'),'sort':sort,'direction':direction,'per_page':size,**filters}
    for page in range(1,last+1):
        entries,pg=directory(s,{**base,'page':page})
        exp=expected[(page-1)*size:page*size]
        h.check('pagination exact count, requested page and last page',pg=={'page':page,'per_page':size,'total':len(expected),'last_page':last})
        h.check('deterministic page order and exact immutable identity',[(x['id'],x['draft_revision_id']) for x in entries]==[(x['id'],x['draft']['id']) for x in exp])
        seen.extend(x['id'] for x in entries)
    h.check('all expected IDs appear once across page boundaries',seen==[x['id'] for x in expected] and len(set(seen))==len(seen))
    beyond,pg=directory(s,{**base,'page':last+1});h.check('beyond last page safely empty',not beyond and pg['total']==len(expected))


def fixture_login():
    if os.getenv('GUARD_DISPOSABLE')!='1':raise ValueError('Refusing mutation without GUARD_DISPOSABLE=1')
    admin=h.origin(os.environ['GUARD_ADMIN_ORIGIN']);pub=h.origin(os.environ['GUARD_STATIC_ORIGIN']);assert admin!=pub
    e=h.Session(admin).login(os.getenv('GUARD_EDITOR_EMAIL','editor@kern.test'),os.environ['GUARD_EDITOR_PASSWORD'])
    p=h.Session(admin).login(os.getenv('GUARD_PUBLISHER_EMAIL','publisher@kern.test'),os.environ['GUARD_PUBLISHER_PASSWORD'])
    assert os.environ['GUARD_EDITOR_PASSWORD']!=os.environ['GUARD_PUBLISHER_PASSWORD']
    v=h.Session(admin).login(os.getenv('GUARD_DENIED_EMAIL','viewer@kern.test'),os.environ['GUARD_DENIED_PASSWORD'],allow_denied_landing=True)
    return e,p,v,h.Session(admin),h.Session(pub)


def main():
    editor,publisher,viewer,anon,visitor=fixture_login()
    query={'type':'page','q':D['prefix'].lstrip('/'),'sort':'title','direction':'asc','page':1,'per_page':25}
    for denied in (viewer,anon):h.status(denied.request('/api/v1/content?'+urlencode(query)),(401,403),'unauthorized directory names, totals and search denied')
    rows=make_fixture(editor)
    paged(editor,rows,size=25)
    paged(editor,rows,sort='path',direction='desc',size=50)
    same_title=[x for x in rows if x['title']==D['duplicate_title']]
    duplicates,pg=directory(editor,{'type':'page','q':D['duplicate_title'],'sort':'title','direction':'asc','page':1,'per_page':25});h.check('equal-title stable UUID tie-break', [x['id'] for x in duplicates]==sorted(x['id'] for x in same_title) and pg['total']==len(same_title))
    for value,expected in [('%',[rows[6]]),('_',[rows[6]]),('guard-studio-page-007',[rows[6]]),('GUARD-STUDIO-PAGE-007',[rows[6]]),('not-a-real-guard-page',[])]:
        data,pg=directory(editor,{'type':'page','q':value,'page':1,'per_page':25});h.check('literal case-insensitive whole-dataset search: '+value,{x['id'] for x in data}=={x['id'] for x in expected} and pg['total']==len(expected))
    for invalid in [{'page':0},{'per_page':101},{'per_page':1},{'sort':'fields.secret'},{'direction':'DROP'},{'publication':'everything'},{'status':'deleted'},{'type':'unknown'},{'q':'x'*121},{'q':'bad\x01'}]:
        h.result_json(editor.request('/api/v1/content?'+urlencode({**query,**invalid})),422,'invalid directory query denied')
    h.check('rejected query does not mutate rows',directory(editor,query)[1]['total']==D['count'])
    # A real first publication of required 12 items and one selected synthetic
    # page, never select all other 124 directory drafts.
    existing=h.items(editor); byPath={x['path']:x for x in existing}; selected=[h.read(editor,byPath[path]['id']) for path in SPEC['initial_paths']]
    live=rows[0]; result,_=h.publish(publisher,h.publication_input([*selected,live]));h.check('directory fixture release selected one synthetic page only',result['published_revisions'][live['id']]==live['draft']['id'] and not set(x['id'] for x in rows[1:])&set(result['published_revisions']))
    old=h.page_response(visitor,live['path'],200)[0];h.status(visitor.request(rows[-1]['path'],html=True),404,'unselected directory draft never public')
    changed=h.result_json(h.revise(editor,live,title=live['title']+' saved update'),201,'create saved successor for live page')
    active,pg=directory(editor,{**query,'publication':'changed'});h.check('published with saved changes filter exact',[x['id'] for x in active]==[live['id']] and pg['total']==1)
    active,pg=directory(editor,{**query,'publication':'live'});h.check('in-sync live filter excludes changed',not active and pg['total']==0)
    active,pg=directory(editor,{**query,'publication':'draft'});h.check('never-published draft count exact',pg['total']==D['count']-1 and live['id'] not in [x['id'] for x in active])
    archive_path=f"/api/v1/content/{live['id']}/archive"; args={'base_revision_id':changed['draft']['id']}
    h.status(editor.post(archive_path,args),403,'contributor archive denied');h.status(publisher.post(archive_path,args,token=False),419,'archive without CSRF denied')
    archived=h.result_json(publisher.post(archive_path,args),200,'publisher explicitly requests archive');h.check('archive lifecycle recorded without live pointer change',archived['status']=='archived' and archived['published_revision_id']==live['draft']['id'])
    active,pg=directory(editor,{**query,'status':'archived'});h.check('archived filter exact',[x['id'] for x in active]==[live['id']] and pg['total']==1)
    active,pg=directory(editor,{**query,'status':'active'});h.check('active filter excludes archived',pg['total']==D['count']-1)
    h.check('archive draft alone preserves actual preceding public bytes',h.page_response(visitor,live['path'],200)[0]==old)
    h.publish(publisher,h.publication_input([],archives=[live['id']]));h.status(visitor.request(live['path'],html=True),404,'explicit authorized archive release removes only selected row')
    h.page_response(visitor,'/about',200);h.status(visitor.request(rows[-1]['path'],html=True),404,'remaining directory drafts stay private')
    print(f'GUARD PHASE2B1 DIRECTORY HTTP SUMMARY {h.PASS} passed, zero raised failures; browser return/filter/bulk and theme fidelity separately.')

if __name__=='__main__':
    try:main()
    except Exception as e:print(f'GUARD PHASE2B1 DIRECTORY HTTP NOT PASSED after {h.PASS} checks: {e}',file=sys.stderr);sys.exit(1)
