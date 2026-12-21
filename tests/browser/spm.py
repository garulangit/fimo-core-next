import json, os
from pathlib import Path
from urllib.request import Request,urlopen
from playwright.sync_api import sync_playwright,expect
stable,rebuild=os.environ['STABLE_ORIGIN'],os.environ['WEB_ORIGIN']
evidence=Path(os.environ['EVIDENCE_DIR'])
cookie=json.loads(os.environ['BUS_TEST_SESSIONS'])['spm_manager']
def api(path,body=None):
    request=Request(os.environ['API_INTERNAL_URL']+'/api/'+path,data=json.dumps(body).encode() if body else None,
        headers={'content-type':'application/json','origin':rebuild,'cookie':'fimo_session='+cookie})
    with urlopen(request) as response:return json.load(response)
rates=api('spm/rates')
Path(os.environ['FIXTURE_ROWS']).with_name('rates.json').write_text(json.dumps(rates['rates']))
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    def open_page(origin,viewport,path):
        ctx=browser.new_context(viewport=viewport,reduced_motion='reduce')
        ctx.add_cookies([{'url':origin,'name':'fimo_session','value':cookie},{'url':origin,'name':'fixture_spm','value':'1'}])
        page=ctx.new_page()
        if origin==stable:
            def reference(route):
                name=route.request.url.split('/api/spm/')[-1].split('?')[0]
                route.fulfill(json={'rates':rates,'findings':{'findings':[],'total':0,'monthCounts':{}},'batches':{'batches':[]},'penalties':{'penalties':[]},'reconciliation/summary':{'summary':[]}}[name])
            page.route('**/api/spm/**',reference)
        page.goto(origin+path)
        return ctx,page
    desktop={'width':1440,'height':900}
    for path,heading in [('/spm','Denda SPM'),('/spm/rates','Besaran Denda'),('/spm/reconciliation','Rekonsiliasi'),('/spm/penalties','Denda')]:
        for viewport,mode in [(desktop,'desktop'),({'width':390,'height':844},'mobile')]:
            bounds=[]
            for origin,kind in [(stable,'stable'),(rebuild,'rebuild')]:
                ctx,page=open_page(origin,viewport,path)
                title=page.get_by_role('heading',name=heading,exact=True).first
                expect(title).to_be_visible();bounds.append(title.bounding_box())
                if path.endswith('/rates'):
                    page.get_by_placeholder('Kode, deskripsi, basis').fill('OP-021')
                    expect(page.locator('tbody tr')).to_have_count(1)
                    expect(page.locator('tbody')).to_contain_text('1.000.000')
                if path.endswith('/reconciliation'):
                    with page.expect_download() as event:page.get_by_role('button',name='Unduh format CSV regulator (Dishub)').click()
                    assert 'Waktu Bus Rusak' in event.value.path().read_text()
                page.screenshot(path=str(evidence/f'spm-{path.split("/")[-1]}-{mode}-{kind}.png'),animations='disabled')
                ctx.close()
            for key in ['x','y','height']:assert abs(bounds[0][key]-bounds[1][key])<=1.1,(path,mode,key,bounds)
        print('SPM PASS',path,'stable desktop/mobile headings and layout',flush=True)
    api('buses',{'no_polisi':'SYN SPM UI','hull_no':'A995','operator':'PT AMI'})
    ctx,page=open_page(rebuild,desktop,'/spm/reconciliation')
    buttons=page.locator('.spm-source-upload')
    with page.expect_download() as event:page.get_by_role('button',name='Unduh format CSV regulator (Dishub)').click()
    header=event.value.path().read_text(encoding='utf-8-sig').splitlines()[0]
    for index,clock in [(0,'04:00'),(1,'03:00')]:
        payload=(header+'\n1,09/12/2026,09:00,A995,SYN,SYN,SYN,,12:00,,'+clock).encode()
        buttons.nth(index).locator('input[type=file]').set_input_files({'name':f'SYN-{index}.csv','mimeType':'text/csv','buffer':payload})
        buttons.nth(index).get_by_role('button',name='Simpan',exact=True).click()
        expect(buttons.nth(index).locator('.spm-source-head')).to_contain_text('Tersimpan')
    row=page.locator('#spm-reconciliation-results tbody tr').filter(has_text='A995')
    row.get_by_role('button',name='Disetujui',exact=True).click()
    expect(row).to_have_count(0)
    page.locator('.spm-tabs').get_by_role('button',name='Disetujui manual').click()
    expect(row.locator('.pill')).to_have_text('Disetujui')
    page.goto(rebuild+'/spm/penalties')
    page.locator('.spm-work select').first.select_option('2026-12')
    page.get_by_role('button',name='Buat penetapan dari Disetujui terpetakan (1)').click()
    expect(page.locator('p[role=status]')).to_contain_text('1 snapshot baru')
    expect(page.locator('.spm-report tbody')).to_contain_text('500.000')
    ctx.close();browser.close()
    print('SPM PASS live two-source CSV import, review, determination and frozen amount',flush=True)
