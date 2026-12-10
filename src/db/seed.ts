import type { SpeseDatabase } from './database'
import type { Category, FlowKind, Rule } from './types'
import { getPatternSpecificityScore } from '../utils/rulesEngine'

interface PresetMacro {
  id: string
  name: string
  kind: FlowKind
  color: string
  subcategories?: { id: string; name: string }[]
}

export const CATEGORY_COLOR_PALETTE = [
  '#F59E0B', // Ambra
  '#F43F5E', // Rosa/Corallo
  '#10B981', // Smeraldo
  '#8B5CF6', // Viola
  '#0EA5E9', // Azzurro
  '#64748B', // Grigio ardesia
  '#EC4899', // Magenta
  '#14B8A6', // Verde acqua
  '#EAB308', // Giallo ocra
  '#3B82F6', // Blu
  '#EF4444', // Rosso
  '#84CC16', // Lime
] as const

const PRESET_CATEGORIES: PresetMacro[] = [
  // Uscite
  {
    id: 'cat-shopping',
    name: 'Shopping',
    kind: 'expense',
    color: '#F59E0B',
    subcategories: [
      { id: 'sub-shopping-amazon', name: 'Amazon' },
      { id: 'sub-shopping-vinted', name: 'Vinted' },
      { id: 'sub-shopping-altro', name: 'Altro' },
    ],
  },
  {
    id: 'cat-cibo',
    name: 'Cibo',
    kind: 'expense',
    color: '#F43F5E',
    subcategories: [
      { id: 'sub-cibo-justeat', name: 'Just Eat' },
      { id: 'sub-cibo-deliveroo', name: 'Deliveroo' },
      { id: 'sub-cibo-ristoranti', name: 'Ristoranti' },
      { id: 'sub-cibo-bar', name: 'Bar e caffè' },
    ],
  },
  {
    id: 'cat-spesa',
    name: 'Spesa',
    kind: 'expense',
    color: '#10B981',
    subcategories: [
      { id: 'sub-spesa-lidl', name: 'Lidl' },
      { id: 'sub-spesa-coop', name: 'Coop' },
      { id: 'sub-spesa-altro', name: 'Altro supermercati' },
    ],
  },
  {
    id: 'cat-abbonamenti',
    name: 'Abbonamenti',
    kind: 'expense',
    color: '#8B5CF6',
    subcategories: [
      { id: 'sub-abb-netflix', name: 'Netflix' },
      { id: 'sub-abb-altri', name: 'Altri abbonamenti' },
    ],
  },
  {
    id: 'cat-bollette',
    name: 'Bollette',
    kind: 'expense',
    color: '#0EA5E9',
    subcategories: [
      { id: 'sub-bollette-luce', name: 'Luce' },
      { id: 'sub-bollette-gas', name: 'Gas' },
      { id: 'sub-bollette-internet', name: 'Internet e telefono' },
      { id: 'sub-bollette-altro', name: 'Altro' },
    ],
  },
  {
    id: 'cat-altri',
    name: 'Altri',
    kind: 'expense',
    color: '#64748B',
    subcategories: [
      { id: 'sub-altri-paypal', name: 'PayPal' },
      { id: 'sub-altri-varie', name: 'Varie' },
    ],
  },
  // Entrate
  { id: 'inc-stipendio', name: 'Stipendio', kind: 'income', color: '#22C55E' },
  { id: 'inc-accrediti', name: 'Accrediti', kind: 'income', color: '#14B8A6' },
  { id: 'inc-paypal', name: 'PayPal', kind: 'income', color: '#3B82F6' },
  { id: 'inc-rimborsi', name: 'Rimborsi', kind: 'income', color: '#06B6D4' },
  { id: 'inc-altro', name: 'Altro', kind: 'income', color: '#84CC16' },
]

export function buildPresetCategories(): Category[] {
  const result: Category[] = []
  let expenseOrder = 0
  let incomeOrder = 0

  for (const macro of PRESET_CATEGORIES) {
    const macroOrder = macro.kind === 'expense' ? expenseOrder++ : incomeOrder++
    result.push({
      id: macro.id,
      name: macro.name,
      kind: macro.kind,
      parentId: null,
      color: macro.color,
      sortOrder: macroOrder,
      monthlyBudgetCents: null,
    })

    if (macro.subcategories) {
      macro.subcategories.forEach((sub, idx) => {
        result.push({
          id: sub.id,
          name: sub.name,
          kind: macro.kind,
          parentId: macro.id,
          color: macro.color,
          sortOrder: idx,
          monthlyBudgetCents: null,
        })
      })
    }
  }

  return result
}

interface PresetRuleDef {
  pattern: string
  kind: FlowKind
  categoryId: string
  subcategoryId: string | null
}

const PRESET_RULES_DEFS: PresetRuleDef[] = [
  // Shopping
  { pattern: 'amazon prime', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'prime video', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'amazon', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-amazon' },
  { pattern: 'amzn', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-amazon' },
  { pattern: 'vinted', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-vinted' },
  { pattern: 'zalando', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-altro' },
  { pattern: 'ikea', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-altro' },
  { pattern: 'decathlon', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-altro' },
  { pattern: 'zara', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-altro' },
  { pattern: 'shein', kind: 'expense', categoryId: 'cat-shopping', subcategoryId: 'sub-shopping-altro' },

  // Cibo
  { pattern: 'just eat', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-justeat' },
  { pattern: 'justeat', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-justeat' },
  { pattern: 'deliveroo', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-deliveroo' },
  { pattern: 'glovo', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-ristoranti' },
  { pattern: 'ristorante', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-ristoranti' },
  { pattern: 'pizzeria', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-ristoranti' },
  { pattern: 'trattoria', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-ristoranti' },
  { pattern: 'mcdonald', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-ristoranti' },
  { pattern: 'burger king', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-ristoranti' },
  { pattern: 'starbucks', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-bar' },
  { pattern: 'autogrill', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-bar' },
  { pattern: 'pasticceria', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-bar' },
  { pattern: 'caffetteria', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-bar' },
  { pattern: 'bar', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-bar' },

  // Spesa
  { pattern: 'lidl', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-lidl' },
  { pattern: 'ipercoop', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-coop' },
  { pattern: 'unicoop', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-coop' },
  { pattern: 'coop', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-coop' },
  { pattern: 'esselunga', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'conad', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'carrefour', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'eurospin', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'aldi', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'despar', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'penny', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'pam', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'md', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },

  // Abbonamenti
  { pattern: 'netflix', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-netflix' },
  { pattern: 'ntflx', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-netflix' },
  { pattern: 'spotify', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'disney', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'dazn', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'icloud', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'google one', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'youtube', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },

  // Bollette
  { pattern: 'enel', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'eni plenitude', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'sorgenia', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'a2a', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'edison', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'hera', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'acea', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'iren', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-luce' },
  { pattern: 'italgas', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-gas' },
  { pattern: 'eni gas', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-gas' },
  { pattern: 'fastweb', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-internet' },
  { pattern: 'vodafone', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-internet' },
  { pattern: 'iliad', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-internet' },
  { pattern: 'windtre', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-internet' },
  { pattern: 'postemobile', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-internet' },
  { pattern: 'tim', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-internet' },

  // Altri Uscite
  { pattern: 'paypal', kind: 'expense', categoryId: 'cat-altri', subcategoryId: 'sub-altri-paypal' },

  // Entrate
  { pattern: 'stipendio', kind: 'income', categoryId: 'inc-stipendio', subcategoryId: null },
  { pattern: 'emolumenti', kind: 'income', categoryId: 'inc-stipendio', subcategoryId: null },
  { pattern: 'busta paga', kind: 'income', categoryId: 'inc-stipendio', subcategoryId: null },
  { pattern: 'paypal', kind: 'income', categoryId: 'inc-paypal', subcategoryId: null },
  { pattern: 'rimborso', kind: 'income', categoryId: 'inc-rimborsi', subcategoryId: null },
  { pattern: 'cashback', kind: 'income', categoryId: 'inc-rimborsi', subcategoryId: null },
  { pattern: 'storno', kind: 'income', categoryId: 'inc-rimborsi', subcategoryId: null },
  { pattern: 'accredito', kind: 'income', categoryId: 'inc-accrediti', subcategoryId: null },
]

export function buildPresetRules(): Rule[] {
  const sorted = [...PRESET_RULES_DEFS].sort(
    (a, b) =>
      getPatternSpecificityScore(b.pattern) - getPatternSpecificityScore(a.pattern),
  )

  return sorted.map((def, idx) => ({
    id: `rule-preset-${def.kind}-${def.pattern.replace(/[^a-z0-9]/g, '_')}-${idx}`,
    pattern: def.pattern,
    kind: def.kind,
    categoryId: def.categoryId,
    subcategoryId: def.subcategoryId,
    priority: idx,
    enabled: true,
    isPreset: true,
  }))
}

const seedPromises = new WeakMap<SpeseDatabase, Promise<void>>()

export function ensureDatabaseSeeded(database: SpeseDatabase): Promise<void> {
  const existing = seedPromises.get(database)
  if (existing) return existing

  const promise = (async () => {
    await database.transaction(
      'rw',
      database.categories,
      database.rules,
      database.settings,
      async () => {
        const catCount = await database.categories.count()
        if (catCount === 0) {
          await database.categories.bulkPut(buildPresetCategories())
        }

        const ruleCount = await database.rules.count()
        if (ruleCount === 0) {
          const existingCats = new Set(
            (await database.categories.toArray()).map((c) => c.id),
          )
          const validRules = buildPresetRules().filter((r) =>
            existingCats.has(r.categoryId),
          )
          if (validRules.length > 0) {
            await database.rules.bulkPut(validRules)
          }
        }

        const settings = await database.settings.get('app')
        if (!settings) {
          await database.settings.put({
            id: 'app',
            chartType: 'doughnut',
            theme: 'dark',
            autoLockSeconds: 30,
            lastBackupAt: null,
            backupReminderSnoozedUntil: null,
            pinHash: null,
          })
        }
      },
    )
  })().catch((err) => {
    seedPromises.delete(database)
    throw err
  })

  seedPromises.set(database, promise)
  return promise
}
