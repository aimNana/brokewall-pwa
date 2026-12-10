import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SpeseDatabase } from '../database'
import {
  buildHeaderSignature,
  commitImportedRows,
  findMatchingMappingForRows,
  getExistingDedupCounts,
  getSavedImportMappings,
  saveImportMapping,
  undoImportBatch,
} from '../importService'
import { buildPresetCategories, buildPresetRules } from '../seed'
import { SAMPLE_ITALIAN_BANK_CSV } from '../../utils/sampleItalianCsv'
import {
  buildPreviewRows,
  guessColumnMapping,
  parseCsvBuffer,
} from '../../utils/statementParser'

describe('importService e anti-duplicati', () => {
  let testDb: SpeseDatabase

  beforeEach(async () => {
    testDb = new SpeseDatabase(`test-imp-${Math.random().toString(36).slice(2)}`)
    await testDb.categories.bulkPut(buildPresetCategories())
    await testDb.rules.bulkPut(buildPresetRules())
  })

  afterEach(async () => {
    await testDb.delete()
  })

  it('importa due caffè identici nello stesso giorno alla prima importazione e li salta tutti alla reimportazione', async () => {
    const raw = parseCsvBuffer(
      new TextEncoder().encode(SAMPLE_ITALIAN_BANK_CSV).buffer,
    )
    const rules = await testDb.rules.toArray()
    const guessed = guessColumnMapping(
      raw.rows[raw.suggestedSkipRows],
      raw.rows.slice(raw.suggestedSkipRows + 1),
    )
    const mapping = { ...guessed, skipRows: raw.suggestedSkipRows }

    // Prima importazione
    const existing1 = await getExistingDedupCounts(testDb)
    const preview1 = buildPreviewRows(raw.rows, mapping, rules, existing1)
    const coffees1 = preview1.filter((r) =>
      r.originalDescription.includes('BAR CENTRALE'),
    )
    expect(coffees1).toHaveLength(2)
    expect(coffees1.every((c) => !c.isDuplicate)).toBe(true)

    const res1 = await commitImportedRows(testDb, preview1, {
      fileName: 'esempio.csv',
      profileName: 'Banca',
    })
    expect(res1.importedCount).toBe(15)
    expect(res1.skippedDuplicates).toBe(0)
    expect(res1.batchId).toBeTruthy()

    // Seconda importazione dello stesso file: tutti duplicati saltati!
    const existing2 = await getExistingDedupCounts(testDb)
    const preview2 = buildPreviewRows(raw.rows, mapping, rules, existing2)
    expect(preview2.every((r) => r.isDuplicate)).toBe(true)

    const res2 = await commitImportedRows(testDb, preview2)
    expect(res2.importedCount).toBe(0)
    expect(res2.skippedDuplicates).toBe(15)

    // Annulla l'importazione tramite batchId: rimuove tutti i 15 movimenti
    const removed = await undoImportBatch(testDb, res1.batchId!)
    expect(removed).toBe(15)
    expect(await testDb.transactions.count()).toBe(0)
    expect(await testDb.importBatches.count()).toBe(0)
  })

  it('salva più profili di mappatura (Conto vs Prepagata) e riconosce automaticamente quello giusto', async () => {
    await saveImportMapping(testDb, {
      name: 'Conto Banca',
      headerSignature: buildHeaderSignature([
        'Data Contabile',
        'Causale',
        'Dare',
        'Avere',
      ]),
      delimiter: ';',
      encoding: 'utf-8',
      skipRows: 2,
      dateCol: 0,
      descCol: 1,
      amountMode: 'split',
      amountCol: null,
      incomeCol: 3,
      expenseCol: 2,
      dateFormat: 'DD/MM/YYYY',
    })

    await saveImportMapping(testDb, {
      name: 'Carta Prepagata',
      headerSignature: buildHeaderSignature([
        'Data',
        'Descrizione',
        'Importo',
      ]),
      delimiter: ',',
      encoding: 'utf-8',
      skipRows: 0,
      dateCol: 0,
      descCol: 1,
      amountMode: 'single',
      amountCol: 2,
      incomeCol: null,
      expenseCol: null,
      dateFormat: 'DD/MM/YYYY',
    })

    const saved = await getSavedImportMappings(testDb)
    expect(saved).toHaveLength(2)

    const bankRows = [
      ['Banca Rossi'],
      [''],
      ['Data Contabile', 'Causale', 'Dare', 'Avere'],
      ['10/12/2026', 'Lidl', '40,00', ''],
    ]
    const cardRows = [
      ['Data', 'Descrizione', 'Importo'],
      ['10/12/2026', 'Amazon', '-25,00'],
    ]

    expect(findMatchingMappingForRows(bankRows, saved)?.name).toBe(
      'Conto Banca',
    )
    expect(findMatchingMappingForRows(cardRows, saved)?.name).toBe(
      'Carta Prepagata',
    )
  })
})
