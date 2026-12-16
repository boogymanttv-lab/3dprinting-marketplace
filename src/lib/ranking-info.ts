/** The public description of how listings are ordered. It mirrors the real queries (see tests/005j-phase1.test.mjs, which checks it against them). */
export const RANKING_SORTS = [
  { key: 'default', label: 'Препоръчани (по подразбиране)', order: ['promo_rank desc', 'created_at desc'],
    text: 'Първо са обявите с активно платено или кредитно промотиране (ТОП, VIP, Промо — в този ред), а в рамките на едно ниво — най-новите.' },
  { key: 'newest', label: 'Най-нови', order: ['created_at desc'], text: 'Само по дата на публикуване, без промотиране.' },
  { key: 'price-asc', label: 'Цена: ниска към висока', order: ['price asc'], text: 'Само по цена.' },
  { key: 'price-desc', label: 'Цена: висока към ниска', order: ['price desc'], text: 'Само по цена.' },
  { key: 'popular', label: 'Най-гледани', order: ['view_count desc'], text: 'По брой прегледи.' },
] as const
export const NOT_RANKING_FACTORS = [
  'Значките „Проверен“ и „Топ производител“ се показват, но не променят реда на обявите.',
  'Абонаментният план на производителя не променя реда; промотирането е отделна услуга.',
  'Рекламните позиции са маркирани като „Реклама“ и не са част от класирането.',
]
