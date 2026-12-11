import { describe, expect, it } from 'vitest'
import { buildPresetRules } from '../../db/seed'
import { SAMPLE_ITALIAN_BANK_CSV } from '../sampleItalianCsv'
import {
  buildPreviewRows,
  decodeTextBuffer,
  guessColumnMapping,
  parseCsvBuffer,
  parseItalianDateToIso,
  parseSignedItalianAmount,
} from '../statementParser'

describe('statementParser', () => {
  it('decodifica correttamente Windows-1252 quando non è UTF-8 valido', () => {
    // Byte 0xE8 = 'è' in Windows-1252 (invalido come byte singolo in UTF-8)
    const bytes = new Uint8Array([0x63, 0x61, 0x66, 0x66, 0xe8])
    const decoded = decodeTextBuffer(bytes.buffer)
    expect(decoded.encoding).toBe('windows-1252')
    expect(decoded.text).toBe('caffè')
  })

  it('interpreta date italiane, ISO e seriali Excel', () => {
    expect(parseItalianDateToIso('10/12/2026')).toBe('2026-12-10')
    expect(parseItalianDateToIso('2026-12-10 14:32:00', 'YYYY-MM-DD')).toBe(
      '2026-12-10',
    )
    expect(parseItalianDateToIso('31/02/2026')).toBeNull()
  })

  it('interpreta importi italiani con segno davanti, dietro o tra parentesi', () => {
    expect(parseSignedItalianAmount('-1.234,56 €')).toEqual({
      amountCents: 123456,
      type: 'expense',
    })
    expect(parseSignedItalianAmount('+1.850,00')).toEqual({
      amountCents: 185000,
      type: 'income',
    })
    expect(parseSignedItalianAmount('45,90-')).toEqual({
      amountCents: 4590,
      type: 'expense',
    })
    expect(parseSignedItalianAmount('(12,00)')).toEqual({
      amountCents: 1200,
      type: 'expense',
    })
  })

  it('salta le righe di intestazione banca e propone la mappatura sul CSV di esempio', () => {
    const encoded = new TextEncoder().encode(SAMPLE_ITALIAN_BANK_CSV)
    const raw = parseCsvBuffer(encoded.buffer)

    expect(raw.delimiter).toBe(';')
    expect(raw.suggestedSkipRows).toBe(2) // riga 3 dopo skipEmptyLines filter

    const headers = raw.rows[raw.suggestedSkipRows]
    const samples = raw.rows.slice(raw.suggestedSkipRows + 1)
    const guessed = guessColumnMapping(headers, samples)

    expect(guessed.dateCol).toBe(0)
    expect(guessed.descCol).toBe(2)
    expect(guessed.amountMode).toBe('single')
    expect(guessed.amountCol).toBe(3)

    const preview = buildPreviewRows(
      raw.rows,
      { ...guessed, skipRows: raw.suggestedSkipRows },
      buildPresetRules(),
      new Map(),
    )

    expect(preview).toHaveLength(15)
    expect(preview.find((r) => r.originalDescription.includes('GIROCONTO'))?.isLikelyTransfer).toBe(true)
    expect(preview.find((r) => r.originalDescription.includes('PALESTRA'))?.status).toBe('uncategorized')
  })

  it('supporta colonne separate Entrate / Uscite (Dare / Avere)', () => {
    const csv = [
      'Data;Causale;Uscite;Entrate',
      '05/12/2026;Spesa Lidl;42,50;',
      '06/12/2026;Rimborso Amazon;;19,99',
    ].join('\n')

    const raw = parseCsvBuffer(new TextEncoder().encode(csv).buffer)
    const guessed = guessColumnMapping(raw.rows[0], raw.rows.slice(1))
    expect(guessed.amountMode).toBe('split')

    const preview = buildPreviewRows(
      raw.rows,
      { ...guessed, skipRows: 0 },
      buildPresetRules(),
      new Map(),
    )
    expect(preview).toHaveLength(2)
    expect(preview[0]).toMatchObject({ type: 'expense', amountCents: 4250 })
    expect(preview[1]).toMatchObject({ type: 'income', amountCents: 1999 })
  })

  it('rileva CSV senza riga di intestazione, esclude Saldo e pulisce esercente', () => {
    const csvNoHeader = [
      '10/12/2026;Pag MAESTRO Carta 1234 esercente GOOGLE*GOOGLE ONE;-2,99;1.200,00',
      '11/12/2026;Bonifico Stipendio;+1.500,00;2.700,00',
    ].join('\n')

    const raw = parseCsvBuffer(new TextEncoder().encode(csvNoHeader).buffer)
    expect(raw.suggestedSkipRows).toBe(-1)

    const guessed = guessColumnMapping([], raw.rows)
    expect(guessed.dateCol).toBe(0)
    expect(guessed.descCol).toBe(1)

    const preview = buildPreviewRows(
      raw.rows,
      { ...guessed, skipRows: raw.suggestedSkipRows },
      buildPresetRules(),
      new Map(),
    )
    expect(preview).toHaveLength(2)
    expect(preview[0]).toMatchObject({
      date: '2026-12-10',
      customName: 'GOOGLE*GOOGLE ONE',
      amountCents: 299,
      type: 'expense',
    })
    expect(preview[0].originalDescription).toContain('Pag MAESTRO Carta 1234')
    expect(preview[1]).toMatchObject({
      date: '2026-12-11',
      amountCents: 150000,
      type: 'income',
    })
  })

  it('ignora la colonna Saldo quando sceglie la colonna importo dai titoli', () => {
    const csvWithBalance = [
      'Data Contabile;Operazione;Importo;Saldo Finale',
      '10/12/2026;Spesa Lidl;-35,20;964,80',
      '11/12/2026;Ristorante Da Mario;-24,00;940,80',
    ].join('\n')

    const raw = parseCsvBuffer(new TextEncoder().encode(csvWithBalance).buffer)
    const guessed = guessColumnMapping(
      raw.rows[raw.suggestedSkipRows],
      raw.rows.slice(raw.suggestedSkipRows + 1),
    )
    expect(guessed.amountMode).toBe('single')
    expect(guessed.amountCol).toBe(2)
  })
})
