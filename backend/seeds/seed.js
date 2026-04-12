// ============================================================
// Seed File — items_master + i18n_strings + data_sources
// Run: node seeds/seed.js
// ============================================================

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

// ------------------------------------------------------------
// 18 ITEMS from the report headers — with multilingual names
// Order matches report column order exactly
// ------------------------------------------------------------
const ITEMS = [
  { code: 'SWEETS',   order: 1,  en: 'Sweets',        ar: 'حلويات',       ur: 'مٹھائی',      fr: 'Sucreries'      },
  { code: 'BISCUITS', order: 2,  en: 'Biscuits',       ar: 'بسكويت',       ur: 'بسکٹ',        fr: 'Biscuits'       },
  { code: 'BREAD',    order: 3,  en: 'Bread',          ar: 'خبز',          ur: 'روٹی',        fr: 'Pain'           },
  { code: 'RUSK',     order: 4,  en: 'Rusk',           ar: 'خبز محمص',     ur: 'رسک',         fr: 'Biscottes'      },
  { code: 'PIZZA',    order: 5,  en: 'Pizza',          ar: 'بيتزا',        ur: 'پیزا',        fr: 'Pizza'          },
  { code: 'CROSS',    order: 6,  en: 'Cross',          ar: 'كروس',         ur: 'کراس',        fr: 'Cross'          },
  { code: 'KITCHEN',  order: 7,  en: 'Kitchen',        ar: 'مطبخ',         ur: 'کچن',         fr: 'Cuisine'        },
  { code: 'DG',       order: 8,  en: 'DG',             ar: 'دي جي',        ur: 'ڈی جی',       fr: 'DG'             },
  { code: 'FC',       order: 9,  en: 'FC',             ar: 'ف ج',          ur: 'ایف سی',      fr: 'FC'             },
  { code: 'DC',       order: 10, en: 'DC',             ar: 'د ج',          ur: 'ڈی سی',       fr: 'DC'             },
  { code: 'NIMKO',    order: 11, en: 'Nimko',          ar: 'نيمكو',        ur: 'نمکو',        fr: 'Nimko'          },
  { code: 'IC_CREAM', order: 12, en: 'Ice Cream',      ar: 'آيس كريم',     ur: 'آئس کریم',    fr: 'Crème Glacée'   },
  { code: 'MILK',     order: 13, en: 'Milk',           ar: 'حليب',         ur: 'دودھ',        fr: 'Lait'           },
  { code: 'BVIT',     order: 14, en: 'BVIT',           ar: 'ب فيت',        ur: 'بی وٹ',       fr: 'BVIT'           },
  { code: 'FEROZEN',  order: 15, en: 'Frozen',         ar: 'مجمد',         ur: 'منجمد',       fr: 'Surgelés'       },
  { code: 'GHEE',     order: 16, en: 'Ghee',           ar: 'سمن',          ur: 'گھی',         fr: 'Ghee'           },
  { code: 'CSD',      order: 17, en: 'CSD',            ar: 'ج س د',        ur: 'سی ایس ڈی',   fr: 'CSD'            },
  { code: 'WH',       order: 18, en: 'WH',             ar: 'مستودع',       ur: 'ڈبلیو ایچ',   fr: 'Entrepôt'       },
];

// ------------------------------------------------------------
// I18N STRINGS — all UI label keys
// ------------------------------------------------------------
const I18N_STRINGS = [
  // Transaction Types
  { key: 'type_dispatch',   en: 'Dispatch',    ar: 'إرسال',          ur: 'ڈسپیچ',        fr: 'Expédition'     },
  { key: 'type_return',     en: 'Return',      ar: 'إرجاع',          ur: 'واپسی',         fr: 'Retour'         },
  { key: 'type_tdispatch',  en: 'T-Dispatch',  ar: 'صافي الإرسال',   ur: 'نیٹ ڈسپیچ',    fr: 'Exp. nette'     },
  { key: 'type_sale',       en: 'Sale',        ar: 'مبيعات',         ur: 'فروخت',         fr: 'Vente'          },
  { key: 'type_diff',       en: 'Difference',  ar: 'الفرق',          ur: 'فرق',           fr: 'Différence'     },

  // KPI Labels
  { key: 'kpi_dispatched',  en: 'Total Dispatched', ar: 'إجمالي المُرسَل',   ur: 'کل ڈسپیچ',      fr: 'Total expédié'    },
  { key: 'kpi_returned',    en: 'Total Returned',   ar: 'إجمالي المُعاد',    ur: 'کل واپسی',      fr: 'Total retourné'   },
  { key: 'kpi_sold',        en: 'Total Sold',       ar: 'إجمالي المباع',     ur: 'کل فروخت',      fr: 'Total vendu'      },
  { key: 'kpi_diff',        en: 'Net Difference',   ar: 'صافي الفرق',        ur: 'خالص فرق',      fr: 'Diff. nette'      },
  { key: 'kpi_return_rate', en: 'Return Rate',      ar: 'معدل الإرجاع',      ur: 'واپسی شرح',     fr: 'Taux de retour'   },

  // Navigation
  { key: 'nav_dashboard',   en: 'Dashboard',   ar: 'لوحة التحكم',    ur: 'ڈیش بورڈ',      fr: 'Tableau de bord'  },
  { key: 'nav_branches',    en: 'Branches',    ar: 'الفروع',         ur: 'برانچز',         fr: 'Succursales'      },
  { key: 'nav_items',       en: 'Items',       ar: 'المنتجات',       ur: 'اشیاء',          fr: 'Articles'         },
  { key: 'nav_reports',     en: 'Reports',     ar: 'التقارير',       ur: 'رپورٹس',         fr: 'Rapports'         },
  { key: 'nav_ai_chat',     en: 'AI Chat',     ar: 'محادثة الذكاء',  ur: 'اے آئی چیٹ',    fr: 'Chat IA'          },
  { key: 'nav_settings',    en: 'Settings',    ar: 'الإعدادات',      ur: 'ترتیبات',        fr: 'Paramètres'       },

  // Period Selector
  { key: 'period_daily',    en: 'Daily',       ar: 'يومي',           ur: 'روزانہ',         fr: 'Quotidien'        },
  { key: 'period_weekly',   en: 'Weekly',      ar: 'أسبوعي',         ur: 'ہفتہ وار',       fr: 'Hebdomadaire'     },
  { key: 'period_monthly',  en: 'Monthly',     ar: 'شهري',           ur: 'ماہانہ',         fr: 'Mensuel'          },

  // Table Headers
  { key: 'col_branch',      en: 'Branch',      ar: 'الفرع',          ur: 'برانچ',          fr: 'Succursale'       },
  { key: 'col_area',        en: 'Area',        ar: 'المنطقة',        ur: 'علاقہ',          fr: 'Zone'             },
  { key: 'col_city',        en: 'City',        ar: 'المدينة',        ur: 'شہر',            fr: 'Ville'            },
  { key: 'col_total',       en: 'Total',       ar: 'الإجمالي',       ur: 'کل',             fr: 'Total'            },

  // Chat Interface
  { key: 'chat_placeholder',  en: 'Ask anything about your data...',
                               ar: 'اسأل أي شيء عن بياناتك...',
                               ur: 'اپنے ڈیٹا کے بارے میں کچھ بھی پوچھیں...',
                               fr: 'Posez une question sur vos données...'  },
  { key: 'chat_listening',    en: 'Listening...',    ar: 'جاري الاستماع...',  ur: 'سن رہا ہے...',   fr: 'Écoute en cours...' },
  { key: 'chat_thinking',     en: 'Analyzing...',    ar: 'جاري التحليل...',   ur: 'تجزیہ ہو رہا ہے...', fr: 'Analyse...'     },

  // Status
  { key: 'status_positive',  en: 'Surplus',    ar: 'فائض',           ur: 'سرپلس',          fr: 'Excédent'         },
  { key: 'status_negative',  en: 'Loss',       ar: 'خسارة',          ur: 'نقصان',          fr: 'Perte'            },
  { key: 'status_neutral',   en: 'Balanced',   ar: 'متوازن',         ur: 'متوازن',         fr: 'Équilibré'        },
];

// ------------------------------------------------------------
// DEFAULT DATA SOURCES
// ------------------------------------------------------------
const DATA_SOURCES = [
  {
    name: 'PDF / CSV Manual Upload',
    sourceType: 'pdf',
    syncSchedule: null, // manual only
    status: 'active',
  },
  // Future: DB source registered here with connection config
];

// ------------------------------------------------------------
// SEED FUNCTION
// ------------------------------------------------------------
async function main() {
  console.log('🌱 Seeding database...\n');

  // 1. Seed items_master
  console.log('📦 Seeding 18 items...');
  for (const item of ITEMS) {
    await prisma.itemMaster.upsert({
      where: { code: item.code },
      update: {},
      create: {
        code: item.code,
        columnOrder: item.order,
        nameI18n: { en: item.en, ar: item.ar, ur: item.ur, fr: item.fr },
        isActive: true,
      },
    });
  }
  console.log(`   ✅ ${ITEMS.length} items seeded`);

  // 2. Seed i18n_strings
  console.log('\n🌐 Seeding i18n strings...');
  let i18nCount = 0;
  for (const s of I18N_STRINGS) {
    for (const locale of ['en', 'ar', 'ur', 'fr']) {
      await prisma.i18nString.upsert({
        where: { key_locale: { key: s.key, locale } },
        update: { value: s[locale] },
        create: { key: s.key, locale, value: s[locale] },
      });
      i18nCount++;
    }
  }
  console.log(`   ✅ ${i18nCount} strings seeded (${I18N_STRINGS.length} keys × 4 locales)`);

  // 3. Seed data_sources
  console.log('\n🔌 Seeding data sources...');
  for (const ds of DATA_SOURCES) {
    const existing = await prisma.dataSource.findFirst({ where: { name: ds.name } });
    if (!existing) {
      await prisma.dataSource.create({ data: ds });
      console.log(`   ✅ Source created: ${ds.name}`);
    } else {
      console.log(`   ⏭️  Source already exists: ${ds.name}`);
    }
  }

  // 4. Seed default admin user
  console.log('\n👤 Seeding admin user...');
  const bcrypt = require('bcryptjs');
  const hash = await bcrypt.hash('admin123', 10);
  await prisma.user.upsert({
    where: { email: 'admin@company.com' },
    update: {},
    create: {
      email: 'admin@company.com',
      passwordHash: hash,
      name: 'Admin',
      role: 'admin',
      preferredLocale: 'en',
    },
  });
  console.log('   ✅ Admin user: admin@company.com / admin123');

  console.log('\n🎉 Seeding complete!\n');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
