"""Drives the built WarmHug UI against the local integration server (real handler logic)."""
import base64, json, re, time, sys, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:8787'
import os
HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, 'shots')
os.makedirs(SHOTS, exist_ok=True)
errors = []

def jwt(sub, admin=False):
    enc = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    now = int(time.time())
    claims = {'sub': sub, 'email': f'{sub}@example.org', 'exp': now + 36000, 'iat': now, 'token_use': 'id', 'aud': 'localclient'}
    if admin: claims['cognito:groups'] = ['ADMIN']
    return f"{enc({'alg': 'none'})}.{enc(claims)}.sig"

def api(sub, method, path, body=None, admin=False):
    req = urllib.request.Request(BASE + '/api' + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'authorization': jwt(sub, admin), 'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return json.loads(r.read())
    except urllib.error.HTTPError as e: raise RuntimeError(f'{method} {path}: {e.code} {e.read().decode()}')

def dev(path, body=None):
    urllib.request.urlopen(urllib.request.Request(BASE + '/__dev/' + path, method='POST', data=json.dumps(body or {}).encode()))

def login(page, sub, admin=False):
    t = jwt(sub, admin)
    page.goto(BASE + '/__blank')
    page.evaluate("""([u, t]) => { localStorage.clear(); const p = 'CognitoIdentityServiceProvider.localclient';
      localStorage.setItem(p + '.LastAuthUser', u); for (const k of ['idToken','accessToken']) localStorage.setItem(`${p}.${u}.${k}`, t);
      localStorage.setItem(`${p}.${u}.refreshToken`, 'r'); localStorage.setItem(`${p}.${u}.clockDrift`, '0'); localStorage.setItem('warmhug:snow','on'); }""", [sub, t])

def shot(page, name, full=True):
    page.wait_for_timeout(350)
    page.screenshot(path=f'{SHOTS}/{name}.png', full_page=full)

def seed_donation(sub, img, **f):
    k = api(sub, 'POST', '/uploads/presigned-url', {'contentType': 'image/jpeg'})['key']
    dev('put-object', {'key': k, 'file': os.path.join(HERE, 'img', f'{img}.jpg')})
    body = {'name': 'Item', 'category': 'Jackets', 'size': 'M', 'condition': 'Good', 'quantity': 2, 'city': 'Pune', 'description': 'Clean and warm.', 'imageKey': k, 'fulfilment': 'DROPOFF', 'pickupAddress': '12 Baner Road, Pune'}
    body.update(f)
    d = api(sub, 'POST', '/donations', body)
    if d['status'] == 'PENDING': api('admin', 'POST', f"/donations/{d['id']}/approve", {'approve': True}, admin=True)
    return d['id']

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1366, 'height': 900}, device_scale_factor=1)
    page = ctx.new_page()
    page.on('console', lambda m: m.type == 'error' and errors.append(f'console: {m.text}'))
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))

    # ---- Public marketplace (empty state) + signup screen
    page.goto(BASE + '/'); page.wait_for_selector('text=Nothing here yet'); shot(page, '01-marketplace-empty', full=False)
    page.goto(BASE + '/signup'); page.wait_for_selector('text=Join WarmHug'); shot(page, '02-signup', full=False)

    # ---- Donor onboarding through the UI
    login(page, 'dana'); page.goto(BASE + '/dashboard')
    page.wait_for_url('**/onboarding'); page.get_by_role('radio', name=re.compile(r'^Donor\b')).click()
    page.get_by_label('Your name').fill('Dana Kapoor'); page.get_by_label('City').fill('Pune'); page.get_by_label('Phone number').fill('+91 98200 11223')
    page.get_by_role('button', name='Continue').click(); page.wait_for_url('**/donate')

    # ---- Donate through the UI: upload, AI suggestions, edit, review, submit
    page.locator('input[type=file]').set_input_files(os.path.join(HERE, 'img', 'jacket.jpg'))
    page.wait_for_selector('text=Suggestions added');
    expect(page.get_by_label('Item name')).to_have_value('Navy quilted puffer jacket')
    page.get_by_label('Size').fill('M'); page.get_by_label('Quantity').fill('4')
    page.get_by_label('Pickup address (optional)').fill('Flat 4B, Lake View, Baner, Pune')
    page.get_by_label('When are you available? (optional)').fill('Weekday evenings')
    shot(page, '03-donate-form')
    page.get_by_role('button', name='Review donation').click(); page.wait_for_selector('text=Review your donation'); shot(page, '04-donate-review', full=False)
    page.get_by_role('button', name='Submit donation').click(); page.wait_for_selector('text=Thank you!')

    # ---- Admin approves in the UI
    login(page, 'admin', admin=True); page.goto(BASE + '/admin'); page.wait_for_selector('text=Needs attention'); shot(page, '05-admin-overview')
    page.get_by_role('tab', name='Donations').click(); page.get_by_role('button', name='Approve & list').click()
    page.get_by_role('dialog').get_by_role('button', name='Approve').click(); page.wait_for_selector('text=No donations waiting')

    # ---- More donors and stock (API seeding, same handler)
    for u, name in [('dev', 'Dev Malhotra'), ('sara', 'Sara Iyer')]: api(u, 'PUT', '/me', {'displayName': name, 'city': 'Pune', 'role': 'DONOR'})
    seed_donation('dev', 'sweater', name='Hand-knit green sweater', category='Sweaters', size='L', quantity=3, condition='Like New', colour='Green', description='Thick wool, hand-knitted. Washed and folded.')
    seed_donation('sara', 'blanket', name='Woollen check blanket', category='Blankets', size='Double', quantity=6, condition='Good', description='Heavy blankets, great for cold nights.', fulfilment='VOLUNTEER_PICKUP')
    seed_donation('dev', 'scarf', name='Cranberry wool scarf', category='Scarves', size='Free size', quantity=5, condition='New', description='Brand new, still tagged.')
    seed_donation('sara', 'gloves', name='Fleece-lined gloves', category='Gloves', size='M', quantity=8, condition='New', description='Pairs of warm gloves.', city='Mumbai')
    seed_donation('dev', 'hoodie', name='Kids fleece hoodie', category='Hoodies', size='Kids 8', quantity=4, condition='Like New', description='Soft hoodies for children aged 7-9.')
    seed_donation('sara', 'jacket2', name='Red padded jacket', category='Jackets', size='L', quantity=2, condition='Good', description='Warm padded jacket, minor wear on cuffs.')

    # ---- NGO onboarding + verification via UI (AI = medium → admin queue)
    login(page, 'nora'); page.goto(BASE + '/onboarding'); page.get_by_role('radio', name=re.compile(r'^NGO\b')).click()
    page.get_by_label('Organisation name').fill('Warm Hands Trust'); page.get_by_label('City').fill('Pune'); page.get_by_role('button', name='Continue').click()
    page.wait_for_url('**/verification')
    page.get_by_label('Registered organisation name').fill('Warm Hands Trust'); page.get_by_label('Registration number', exact=True).fill('MH/2019/0042')
    page.get_by_label('Contact person', exact=True).fill('Asha Rao'); page.get_by_label('Registered address').fill('22 Camp Road, Pune')
    page.get_by_label('Who you serve and how').fill('We run two night shelters and distribute winter kits to families in Pune.')
    page.locator('input[type=file]').set_input_files(os.path.join(HERE, 'img', 'blanket.jpg')); page.wait_for_selector('text=Uploaded')
    shot(page, '06-verification-form')
    page.get_by_role('button', name='Submit for verification').click(); page.wait_for_selector('text=Your documents are with our verification team')

    # ---- Admin verification queue (screenshot), approve via UI
    login(page, 'admin', admin=True); page.goto(BASE + '/admin'); page.get_by_role('tab', name='Verifications').click()
    page.wait_for_selector('text=AI: needs review'); shot(page, '07-admin-verification')
    page.get_by_role('button', name='Approve').first.click(); page.get_by_role('dialog').get_by_role('button', name='Approve').click()
    page.wait_for_selector('text=Queue is clear')

    # ---- Individual + volunteers (API), requests competing for the 3 sweaters
    for u, role, name in [('ivan', 'INDIVIDUAL', 'Ivan Das'), ('val', 'VOLUNTEER', 'Val Singh'), ('vik', 'VOLUNTEER', 'Vikram Rao')]:
        api(u, 'PUT', '/me', {'displayName': name, 'city': 'Pune', 'role': role, 'phone': '+91 90000 12345'})
        k = api(u, 'POST', '/uploads/presigned-url', {'contentType': 'image/jpeg', 'purpose': 'verification'})['key']; dev('put-object', {'key': k, 'file': os.path.join(HERE, 'img', 'gloves.jpg')})
        det = {'INDIVIDUAL': {'fullName': name, 'city': 'Pune', 'circumstances': 'Two children, no winter clothes after losing work.'},
               'VOLUNTEER': {'fullName': name, 'idType': 'Aadhaar', 'idLast4': '4321', 'city': 'Pune', 'acknowledgedRules': True}}[role]
        api(u, 'POST', '/verification', {**det, 'documentKeys': [k]})
        api('admin', 'POST', f'/admin/verifications/{u}/decision', {'decision': 'APPROVE'}, admin=True)
    r_ivan = api('ivan', 'POST', '/requests', {'category': 'Blankets', 'size': 'Any', 'quantity': 2, 'city': 'Pune', 'urgency': 'HIGH', 'reason': 'Our room has no heating; children are cold at night.', 'receivingMethod': 'VOLUNTEER_DELIVERY', 'deliveryAddress': 'Room 3, Shivaji Nagar, Pune'})

    # NGO creates a request through the UI from a marketplace card
    login(page, 'nora'); page.goto(BASE + '/'); page.wait_for_selector('text=Hand-knit green sweater'); shot(page, '08-marketplace', full=True)
    page.locator('article', has_text='Hand-knit green sweater').get_by_role('button', name='Request this item').click()
    page.wait_for_url('**/requests/new**'); page.get_by_label('Quantity').fill('3')
    page.get_by_role('button', name='Urgent: right now').click()
    page.get_by_label('Why is this needed?').fill('Shelter residents need warm layers before the cold wave this week.')
    page.get_by_text('Donor drops off').click(); page.get_by_label('Delivery address').fill('Warm Hands Shelter, 22 Camp Road, Pune')
    shot(page, '09-request-form')
    page.get_by_role('button', name='Submit request').click(); page.wait_for_selector('text=Request created'); shot(page, '10-request-created', full=False)
    admin_reqs = api('admin', 'GET', '/admin/requests', admin=True)
    api('admin', 'POST', f"/admin/requests/{r_ivan['id']}/decision", {'decision': 'APPROVE'}, admin=True)

    # ---- Donor accepts & arranges handover through the UI, reads code
    login(page, 'dev'); page.goto(BASE + '/dashboard'); page.wait_for_selector('text=Accept match')
    page.get_by_role('button', name='Accept match').first.click(); page.get_by_role('dialog').get_by_role('button', name='Accept match').click()
    page.wait_for_selector('text=Arrange handover'); page.get_by_role('button', name='Arrange handover').first.click()
    page.get_by_role('dialog').get_by_label('When and where').fill('Saturday 11am at the shelter gate'); page.get_by_role('dialog').get_by_role('button', name='Arrange handover').click()
    page.wait_for_selector('text=Handover code'); shot(page, '11-donor-dashboard')
    code = page.locator('p.font-display.tracking-\\[0\\.35em\\]').first.inner_text().strip()

    # ---- NGO confirms receipt, rates, thanks (UI)
    login(page, 'nora'); page.goto(BASE + '/dashboard'); page.wait_for_selector('text=Confirm receipt'); shot(page, '12-ngo-dashboard')
    page.get_by_role('button', name='Confirm receipt').click(); page.get_by_label('Handover code').fill(code)
    page.get_by_role('dialog').get_by_role('button', name='Confirm receipt').click(); page.wait_for_selector('text=Rate donor')
    page.get_by_role('button', name='Rate donor').click(); page.get_by_role('radio', name='5 stars').click(); page.get_by_label('Comment').fill('Lovely sweaters, right on time!')
    page.get_by_role('button', name='Submit rating').click(); page.wait_for_selector('text=Send a thank-you')
    page.get_by_role('button', name='Send a thank-you').click(); page.get_by_role('dialog').get_by_label('Your note').fill('Thank you! Three of our residents wore them the same night.')
    page.get_by_role('dialog').get_by_role('button', name='Send note').click(); page.wait_for_timeout(600)
    shot(page, '13-ngo-completed')

    # ---- Volunteer job board → accept (UI)
    login(page, 'val'); page.goto(BASE + '/dashboard'); page.wait_for_selector('text=Available jobs'); shot(page, '14-volunteer-jobs')
    page.get_by_role('button', name='Accept job').first.click(); page.get_by_role('dialog').get_by_role('button', name='Accept job').click()
    page.wait_for_selector('text=Arrange pickup & drop'); shot(page, '15-volunteer-active')

    # ---- Donor sees thank-you note; notifications
    login(page, 'dev'); page.goto(BASE + '/dashboard'); page.get_by_role('tab', name='Thank-you notes').click(); page.wait_for_selector('text=Three of our residents'); shot(page, '16-donor-notes', full=False)
    page.goto(BASE + '/notifications'); page.wait_for_selector('text=A thank-you note for you'); shot(page, '17-notifications', full=False)

    # ---- Admin allocation history + users
    login(page, 'admin', admin=True); page.goto(BASE + '/admin'); page.get_by_role('tab', name='Allocation').click(); page.wait_for_selector('text=Allocation history'); shot(page, '18-admin-allocation')
    page.get_by_role('tab', name='Users').click(); page.wait_for_selector('text=Dana Kapoor'); shot(page, '19-admin-users', full=False)

    # ---- Mobile
    m = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    mp = m.new_page(); mp.on('pageerror', lambda e: errors.append(f'mobile pageerror: {e}'))
    mp.goto(BASE + '/'); mp.wait_for_selector('text=Share Warmth.'); mp.wait_for_timeout(400)
    mp.screenshot(path=f'{SHOTS}/20-mobile-hero.png')
    mp.evaluate("document.getElementById('browse').scrollIntoView()"); mp.wait_for_timeout(400); mp.screenshot(path=f'{SHOTS}/21-mobile-browse.png')
    overflow = mp.evaluate('document.documentElement.scrollWidth > window.innerWidth')
    mp.get_by_role('button', name='Menu').click(); mp.wait_for_timeout(250); mp.screenshot(path=f'{SHOTS}/22-mobile-menu.png')
    login(mp, 'nora'); mp.goto(BASE + '/dashboard'); mp.wait_for_selector('text=Deliveries'); mp.wait_for_timeout(300); mp.screenshot(path=f'{SHOTS}/23-mobile-dashboard.png', full_page=True)
    overflow2 = mp.evaluate('document.documentElement.scrollWidth > window.innerWidth')
    browser.close()

print('horizontal overflow on mobile:', overflow, overflow2)
print('impact:', api('x', 'GET', '/impact'))
print('ERRORS:', *errors, sep='\n  ') if errors else print('no console/page errors')
