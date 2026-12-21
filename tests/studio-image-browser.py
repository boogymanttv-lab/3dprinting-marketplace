"""Opt-in Chromium integration test; see fixture startup instructions below.

Run Next locally on 127.0.0.1:3111 with .env.development.local and Meshy disabled.
Run STUDIO_TEST_STORAGE=1 node --experimental-strip-types
tests/fixtures/studio-browser-flow.mjs on 127.0.0.1:3123.
Requires Python Playwright and Chromium. The fixture verifies the hosted Sandbox,
uses synthetic auth/privileges and a simulated provider, and never calls Meshy.
"""
import json
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

FIXTURE = 'http://127.0.0.1:3123'


def stats():
    return json.load(urlopen(FIXTURE + '/test/stats'))


def run():
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page()
        replayed = False
        fail_confirmation = False
        hang_confirmation = False

        def api(route):
            nonlocal replayed
            path = route.request.url.split('127.0.0.1:3111', 1)[-1]
            if hang_confirmation and path.startswith('/api/studio/projects/') and route.request.method == 'POST':
                # Leave the request pending to exercise the browser timeout.
                return
            if fail_confirmation and path.startswith('/api/studio/projects/') and route.request.method == 'POST':
                route.fulfill(status=503, json={'error': 'Тестово прекъсване.'})
                return
            response = route.fetch(url=FIXTURE + path, timeout=60000)
            if path == '/api/studio/admin-generate' and response.ok and not replayed:
                before = stats()['providerCalls']
                assert route.fetch(url=FIXTURE + path, timeout=60000).ok
                assert stats()['providerCalls'] == before
                replayed = True
            route.fulfill(response=response)

        page.route('**/api/studio/**', api)
        page.add_init_script('''
            const timeout = AbortSignal.timeout.bind(AbortSignal);
            AbortSignal.timeout = ms => timeout(ms === 75000 ? 1500 : ms);
        ''')
        try:
            page.goto('http://127.0.0.1:3111/studio', wait_until='domcontentloaded', timeout=90000)
            page.get_by_role('button', name='Изображение към 3D').click(timeout=60000)
            page.get_by_text('Premium', exact=True).click()
            initial = stats()
            for index, size in enumerate(['small', 'large', 'jpeg', 'webp']):
                image = urlopen(FIXTURE + '/image/' + size).read()
                ext = 'jpg' if size == 'jpeg' else 'webp' if size == 'webp' else 'png'
                mime = 'image/jpeg' if ext == 'jpg' else 'image/' + ext
                page.locator('input[type=file]').set_input_files({
                    'name': 'test.' + ext, 'mimeType': mime, 'buffer': image})
                page.get_by_role('checkbox', name='Съгласен съм', exact=False).check()
                page.get_by_role('button', name='Генерирай модел').click()
                page.wait_for_function(
                    '(n) => !document.body.innerText.includes("Потвърждаваме изображението")',
                    timeout=90000)
                # Wait for the simulated provider, not a fixed browser delay.
                for _ in range(120):
                    if stats()['providerCalls'] == initial['providerCalls'] + index + 1:
                        break
                    page.wait_for_timeout(500)
                else:
                    raise AssertionError('Provider boundary was not reached')
                page.get_by_role('button', name='Генерирай модел').wait_for(timeout=90000)
            assert replayed
            before_failure = stats()
            fail_confirmation = True
            page.locator('input[type=file]').set_input_files({
                'name': 'test.png', 'mimeType': 'image/png',
                'buffer': urlopen(FIXTURE + '/image/small').read()})
            page.get_by_role('checkbox', name='Съгласен съм', exact=False).check()
            page.get_by_role('button', name='Генерирай модел').click()
            page.get_by_text('Тестово прекъсване.').wait_for(timeout=90000)
            page.get_by_role('button', name='Генерирай модел').wait_for(timeout=90000)
            assert stats()['providerCalls'] == before_failure['providerCalls']
            assert stats()['operations'] == before_failure['operations']
            fail_confirmation = False
            hang_confirmation = True
            page.get_by_role('button', name='Генерирай модел').click()
            page.get_by_text('Връзката прекъсна.', exact=False).wait_for(timeout=15000)
            assert page.get_by_role('button', name='Генерирай модел').is_enabled()
            assert stats()['providerCalls'] == before_failure['providerCalls']
            assert stats()['operations'] == before_failure['operations']
            print('PASS: PNG small/>6 MiB, JPEG, WebP, idempotency, failure, timeout and UI recovery')
        finally:
            browser.close()
            assert json.load(urlopen(FIXTURE + '/test/cleanup'))['ok']


if __name__ == '__main__':
    run()
