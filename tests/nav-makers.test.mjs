// 005F: the "Производители" navigation entry opens /stores (all shops selected); the makers filter stays available on the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('main navigation (desktop and mobile share PRIMARY_LINKS) sends Производители to /stores, without the makers filter', () => {
  const navbar = read('src/components/nav/Navbar.tsx')
  assert.match(navbar, /href: '\/stores', label: 'Производители'/)
  assert.doesNotMatch(navbar, /type=makers/)
  // the mobile menu renders PRIMARY_LINKS, so there is no second copy of the link
  assert.equal((navbar.match(/label: 'Производители'/g) ?? []).length, 1)
  assert.match(navbar, /PRIMARY_LINKS\.map/)
  assert.doesNotMatch(navbar, /label: 'Всички магазини'/)
})

test('footer link does not preselect the filter either', () => {
  assert.doesNotMatch(read('src/components/nav/Footer.tsx'), /type=makers/)
})

test('/stores selects "Всички магазини" by default and keeps the "Изпълняват поръчки" filter', () => {
  const page = read('src/app/stores/page.tsx')
  assert.match(page, /const makers = params\.type === 'makers'/)
  assert.match(page, /label: 'Всички магазини', active: !makers/)
  assert.match(page, /href: '\/stores\?type=makers', label: 'Изпълняват поръчки'/)
})
