import type { SpeseDatabase } from './database'
import type { AppSettings, Category, FlowKind, Rule } from './types'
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

/**
 * Categorie predefinite distribuite con l'app.
 * Ogni nuovo ID aggiunto qui (insieme alle eventuali nuove regole in PRESET_RULES_DEFS)
 * viene aggiunto automaticamente anche a chi ha già installato l'app al primo riavvio/sblocco,
 * senza modificare o reinserire categorie che l'utente ha già rinominato o eliminato.
 */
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
      { id: 'sub-cibo-distributore', name: 'Distributore Automatico' },
      { id: 'sub-cibo-poke', name: 'Pokè' },
      { id: 'sub-cibo-mcdonalds', name: "McDonald's" },
      { id: 'sub-cibo-kfc', name: 'KFC' },
      { id: 'sub-cibo-burgerking', name: 'Burger King' },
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
      { id: 'sub-spesa-eurospin', name: 'Eurospin' },
      { id: 'sub-spesa-pam', name: 'Pam' },
      { id: 'sub-spesa-farmacia', name: 'Farmacia' },
      { id: 'sub-spesa-famila', name: 'Famila' },
      { id: 'sub-spesa-conad', name: 'Conad' },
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
      { id: 'sub-abb-google', name: 'Google' },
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
      { id: 'sub-bollette-bollo', name: 'Imposta Bollo' },
      { id: 'sub-bollette-very', name: 'Very Mobile' },
      { id: 'sub-bollette-affitto', name: 'Affitto' },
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
      { id: 'sub-altri-veterinario', name: 'Veterinario' },
      { id: 'sub-altri-gommista', name: 'Gommista' },
    ],
  },
  {
    id: 'cat-intrattenimento',
    name: 'Intrattenimento',
    kind: 'expense',
    color: '#EC4899',
    subcategories: [
      { id: 'sub-intr-steam', name: 'Steam' },
      { id: 'sub-intr-feltrinelli', name: 'Feltrinelli' },
      { id: 'sub-intr-cinema', name: 'Cinema' },
    ],
  },
  {
    id: 'cat-viaggi',
    name: 'Viaggi',
    kind: 'expense',
    color: '#14B8A6',
    subcategories: [{ id: 'sub-viaggi-treno', name: 'Treno' }],
  },
  // Entrate
  { id: 'inc-stipendio', name: 'Stipendio', kind: 'income', color: '#22C55E' },
  { id: 'inc-accrediti', name: 'Accrediti', kind: 'income', color: '#14B8A6' },
  { id: 'inc-paypal', name: 'PayPal', kind: 'income', color: '#3B82F6' },
  { id: 'inc-rimborsi', name: 'Rimborsi', kind: 'income', color: '#06B6D4' },
  { id: 'inc-altro', name: 'Altro', kind: 'income', color: '#84CC16' },
  { id: 'inc-affitto', name: 'Affitto', kind: 'income', color: '#A855F7' },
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
  { pattern: 'mcdonald', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-mcdonalds' },
  { pattern: 'burger king', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-burgerking' },
  { pattern: 'kfc', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-kfc' },
  { pattern: 'venpay', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-distributore' },
  { pattern: 'poke', kind: 'expense', categoryId: 'cat-cibo', subcategoryId: 'sub-cibo-poke' },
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
  { pattern: 'conad', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-conad' },
  { pattern: 'carrefour', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'eurospin', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-eurospin' },
  { pattern: 'famila', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-famila' },
  { pattern: 'farmacia', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-farmacia' },
  { pattern: 'aldi', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'despar', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'penny', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },
  { pattern: 'pam', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-pam' },
  { pattern: 'md', kind: 'expense', categoryId: 'cat-spesa', subcategoryId: 'sub-spesa-altro' },

  // Abbonamenti
  { pattern: 'netflix', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-netflix' },
  { pattern: 'ntflx', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-netflix' },
  { pattern: 'spotify', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'disney', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'dazn', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'icloud', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },
  { pattern: 'google one', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-google' },
  { pattern: 'google play', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-google' },
  { pattern: 'youtube', kind: 'expense', categoryId: 'cat-abbonamenti', subcategoryId: 'sub-abb-altri' },

  // Bollette
  { pattern: 'imposta bollo', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-bollo' },
  { pattern: 'affitto', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-affitto' },
  { pattern: 'very', kind: 'expense', categoryId: 'cat-bollette', subcategoryId: 'sub-bollette-very' },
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
  { pattern: 'veterinario', kind: 'expense', categoryId: 'cat-altri', subcategoryId: 'sub-altri-veterinario' },
  { pattern: 'gommista', kind: 'expense', categoryId: 'cat-altri', subcategoryId: 'sub-altri-gommista' },
  { pattern: 'pneumatici', kind: 'expense', categoryId: 'cat-altri', subcategoryId: 'sub-altri-gommista' },

  // Intrattenimento & Viaggi
  { pattern: 'steam', kind: 'expense', categoryId: 'cat-intrattenimento', subcategoryId: 'sub-intr-steam' },
  { pattern: 'feltrinelli', kind: 'expense', categoryId: 'cat-intrattenimento', subcategoryId: 'sub-intr-feltrinelli' },
  { pattern: 'uci cinemas', kind: 'expense', categoryId: 'cat-intrattenimento', subcategoryId: 'sub-intr-cinema' },
  { pattern: 'cineplex', kind: 'expense', categoryId: 'cat-intrattenimento', subcategoryId: 'sub-intr-cinema' },
  { pattern: 'trenitalia', kind: 'expense', categoryId: 'cat-viaggi', subcategoryId: 'sub-viaggi-treno' },
  { pattern: 'italo', kind: 'expense', categoryId: 'cat-viaggi', subcategoryId: 'sub-viaggi-treno' },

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

/**
 * Set iniziale delle categorie/regole v1 già presenti prima dell'introduzione del tracking
 * su AppSettings, così chi aggiorna da v1 non si ritrova vecchie categorie predefinite
 * che aveva volutamente eliminato, ma riceve tutte le nuove categorie aggiunte dopo v1.
 */
const LEGACY_V1_PRESET_CATEGORY_IDS = new Set([
  'cat-shopping',
  'sub-shopping-amazon',
  'sub-shopping-vinted',
  'sub-shopping-altro',
  'cat-cibo',
  'sub-cibo-justeat',
  'sub-cibo-deliveroo',
  'sub-cibo-ristoranti',
  'sub-cibo-bar',
  'cat-spesa',
  'sub-spesa-lidl',
  'sub-spesa-coop',
  'sub-spesa-altro',
  'cat-abbonamenti',
  'sub-abb-netflix',
  'sub-abb-altri',
  'cat-bollette',
  'sub-bollette-luce',
  'sub-bollette-gas',
  'sub-bollette-internet',
  'sub-bollette-altro',
  'cat-altri',
  'sub-altri-paypal',
  'sub-altri-varie',
  'inc-stipendio',
  'inc-accrediti',
  'inc-paypal',
  'inc-rimborsi',
  'inc-altro',
])

const LEGACY_V1_PRESET_RULE_KEYS = new Set(
  [
    'expense::amazon prime',
    'expense::prime video',
    'expense::amazon',
    'expense::amzn',
    'expense::vinted',
    'expense::zalando',
    'expense::ikea',
    'expense::decathlon',
    'expense::zara',
    'expense::shein',
    'expense::just eat',
    'expense::justeat',
    'expense::deliveroo',
    'expense::glovo',
    'expense::ristorante',
    'expense::pizzeria',
    'expense::trattoria',
    'expense::mcdonald',
    'expense::burger king',
    'expense::starbucks',
    'expense::autogrill',
    'expense::pasticceria',
    'expense::caffetteria',
    'expense::bar',
    'expense::lidl',
    'expense::ipercoop',
    'expense::unicoop',
    'expense::coop',
    'expense::esselunga',
    'expense::conad',
    'expense::carrefour',
    'expense::eurospin',
    'expense::aldi',
    'expense::despar',
    'expense::penny',
    'expense::pam',
    'expense::md',
    'expense::netflix',
    'expense::ntflx',
    'expense::spotify',
    'expense::disney',
    'expense::dazn',
    'expense::icloud',
    'expense::google one',
    'expense::youtube',
    'expense::enel',
    'expense::eni plenitude',
    'expense::sorgenia',
    'expense::a2a',
    'expense::edison',
    'expense::hera',
    'expense::acea',
    'expense::iren',
    'expense::italgas',
    'expense::eni gas',
    'expense::fastweb',
    'expense::vodafone',
    'expense::iliad',
    'expense::windtre',
    'expense::postemobile',
    'expense::tim',
    'expense::paypal',
    'income::stipendio',
    'income::emolumenti',
    'income::busta paga',
    'income::paypal',
    'income::rimborso',
    'income::cashback',
    'income::storno',
    'income::accredito',
  ].map((k) => k.toLowerCase()),
)

function makeRuleKey(rule: Pick<Rule, 'kind' | 'pattern'>): string {
  return `${rule.kind}::${rule.pattern.trim().toLowerCase()}`
}

export interface PresetSyncPatch {
  addedCategories: Category[]
  addedRules: Rule[]
  nextAppliedCategoryIds: string[]
  nextAppliedRuleKeys: string[]
  needsSettingsUpdate: boolean
}

export function computePresetSyncPatch(
  existingCategories: Category[],
  existingRules: Rule[],
  settings: AppSettings | undefined,
  catalogCategories: Category[] = buildPresetCategories(),
  catalogRules: Rule[] = buildPresetRules(),
): PresetSyncPatch {
  const isFreshDb = existingCategories.length === 0
  const byId = new Map(existingCategories.map((c) => [c.id, c]))

  const appliedCatIds = new Set<string>(
    settings?.appliedPresetCategoryIds
      ? settings.appliedPresetCategoryIds
      : isFreshDb
        ? []
        : [...LEGACY_V1_PRESET_CATEGORY_IDS, ...existingCategories.map((c) => c.id)],
  )

  const addedCategories: Category[] = []

  const getNextSortOrder = (kind: FlowKind, parentId: string | null): number => {
    let maxOrder = -1
    for (const c of byId.values()) {
      if (c.kind === kind && c.parentId === parentId && c.sortOrder > maxOrder) {
        maxOrder = c.sortOrder
      }
    }
    return maxOrder + 1
  }

  for (const preset of catalogCategories) {
    if (appliedCatIds.has(preset.id)) continue
    appliedCatIds.add(preset.id)

    if (byId.has(preset.id)) continue

    // Non creare doppioni se l'utente ha già creato a mano una categoria con lo stesso nome nello stesso livello
    const sameNameExists = [...byId.values()].some(
      (c) =>
        c.kind === preset.kind &&
        c.parentId === preset.parentId &&
        c.name.trim().toLowerCase() === preset.name.trim().toLowerCase(),
    )
    if (sameNameExists) continue

    // Se è una sottocategoria ma la macro padre è stata eliminata dall'utente, non creare orfani
    if (preset.parentId !== null && !byId.has(preset.parentId)) continue

    const inserted: Category = {
      ...preset,
      sortOrder: isFreshDb
        ? preset.sortOrder
        : getNextSortOrder(preset.kind, preset.parentId),
    }
    byId.set(inserted.id, inserted)
    addedCategories.push(inserted)
  }

  const existingRuleKeys = new Set(existingRules.map(makeRuleKey))
  const existingRuleIds = new Set(existingRules.map((r) => r.id))
  const appliedRuleKeys = new Set<string>(
    settings?.appliedPresetRuleKeys
      ? settings.appliedPresetRuleKeys
      : isFreshDb
        ? []
        : [...LEGACY_V1_PRESET_RULE_KEYS, ...existingRuleKeys],
  )

  let nextPriority =
    existingRules.reduce((max, r) => Math.max(max, r.priority), -1) + 1
  const addedRules: Rule[] = []

  for (const rule of catalogRules) {
    const key = makeRuleKey(rule)
    if (appliedRuleKeys.has(key)) continue
    appliedRuleKeys.add(key)

    if (existingRuleKeys.has(key)) continue
    if (!byId.has(rule.categoryId)) continue
    if (rule.subcategoryId !== null && !byId.has(rule.subcategoryId)) continue

    let ruleId = rule.id
    if (existingRuleIds.has(ruleId)) {
      ruleId = `${rule.id}-${Date.now()}-${addedRules.length}`
    }
    existingRuleIds.add(ruleId)
    existingRuleKeys.add(key)

    addedRules.push({
      ...rule,
      id: ruleId,
      priority: isFreshDb ? rule.priority : nextPriority++,
    })
  }

  const prevCatSet = new Set(settings?.appliedPresetCategoryIds ?? [])
  const prevRuleSet = new Set(settings?.appliedPresetRuleKeys ?? [])
  const needsSettingsUpdate =
    !settings ||
    settings.appliedPresetCategoryIds === undefined ||
    settings.appliedPresetRuleKeys === undefined ||
    appliedCatIds.size !== prevCatSet.size ||
    appliedRuleKeys.size !== prevRuleSet.size ||
    [...appliedCatIds].some((id) => !prevCatSet.has(id)) ||
    [...appliedRuleKeys].some((k) => !prevRuleSet.has(k))

  return {
    addedCategories,
    addedRules,
    nextAppliedCategoryIds: [...appliedCatIds],
    nextAppliedRuleKeys: [...appliedRuleKeys],
    needsSettingsUpdate,
  }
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
        const [existingCats, existingRules, existingSettings] = await Promise.all([
          database.categories.toArray(),
          database.rules.toArray(),
          database.settings.get('app'),
        ])

        const patch = computePresetSyncPatch(
          existingCats,
          existingRules,
          existingSettings,
        )

        if (patch.addedCategories.length > 0) {
          await database.categories.bulkPut(patch.addedCategories)
        }
        if (patch.addedRules.length > 0) {
          await database.rules.bulkPut(patch.addedRules)
        }

        if (patch.needsSettingsUpdate) {
          const baseSettings: AppSettings = existingSettings ?? {
            id: 'app',
            chartType: 'doughnut',
            theme: 'dark',
            autoLockSeconds: 30,
            lastBackupAt: null,
            backupReminderSnoozedUntil: null,
            pinHash: null,
          }
          await database.settings.put({
            ...baseSettings,
            appliedPresetCategoryIds: patch.nextAppliedCategoryIds,
            appliedPresetRuleKeys: patch.nextAppliedRuleKeys,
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
