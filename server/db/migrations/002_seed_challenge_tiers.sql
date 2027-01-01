-- Seed default TeleTrade challenge tiers
INSERT INTO challenge_tiers (
  slug, name_ar, name_en, description_ar,
  account_size, price_usd,
  daily_dd_pct, max_dd_pct, profit_target_pct, profit_split_pct,
  max_leverage, is_active, sort_order
)
VALUES
  (
    'starter-1k',
    'الباقة المبتدئة',
    'Starter $1K',
    'مثالية للانطلاق وتجربة شروط التحدي بأقل تكلفة.',
    1000.00, 15.00,
    3.00, 5.00, 10.00, 80.00,
    100, TRUE, 1
  ),
  (
    'pro-5k',
    'باقة المحترفين',
    'Pro $5K',
    'الخيار الأكثر شيوعاً للمتداولين ذوي الخبرة.',
    5000.00, 49.00,
    3.00, 5.00, 10.00, 80.00,
    100, TRUE, 2
  ),
  (
    'elite-10k',
    'باقة النخبة',
    'Elite $10K',
    'رأس مال افتراضي كبير مع نسبة مشاركة أرباح 80%.',
    10000.00, 89.00,
    3.00, 5.00, 10.00, 80.00,
    100, TRUE, 3
  ),
  (
    'vip-25k',
    'باقة VIP',
    'VIP $25K',
    'أعلى رصيد افتراضي للمتداولين المحترفين.',
    25000.00, 199.00,
    3.00, 5.00, 10.00, 80.00,
    100, TRUE, 4
  )
ON CONFLICT (slug) DO NOTHING;
