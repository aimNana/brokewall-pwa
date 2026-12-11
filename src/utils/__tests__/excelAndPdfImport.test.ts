import { describe, expect, it } from 'vitest'
import { buildPresetRules } from '../../db/seed'
import {
  extractTransactionsFromPdfPages,
  type PdfTextToken,
} from '../excelAndPdfImport'
import { buildPreviewRows } from '../statementParser'

describe('extractTransactionsFromPdfPages', () => {
  it('legge PDF bancario a due colonne (Uscita / Entrata) con righe esercente, filigrana laterale e saldi', () => {
    const page1: PdfTextToken[] = [
      // Intestazione tabella stile BNL
      { x: 50, right: 105, y: 702, str: 'LA BANCA HA' },
      { x: 120, right: 185, y: 702, str: 'CON DECORRENZA' },
      { x: 217, right: 300, y: 702, str: 'LA SEGUENTE OPERAZIONE' },
      { x: 446, right: 471, y: 692, str: 'USCITA' },
      { x: 472, right: 478, y: 692, str: 'DI' },
      { x: 506, right: 537, y: 692, str: 'ENTRATA' },
      { x: 539, right: 545, y: 692, str: 'DI' },
      { x: 52, right: 108, y: 672, str: 'DATA CONTABILE' },
      // Saldo iniziale da escludere
      { x: 50, right: 88, y: 658, str: '30/06/2026' },
      { x: 217, right: 267, y: 658, str: 'SALDO INIZIALE' },
      { x: 522, right: 560, y: 658, str: '1.000,00 €' },
      // Movimento 1: Uscita POS con riga esercente sotto
      { x: 50, right: 88, y: 634, str: '03/07/2026' },
      { x: 120, right: 158, y: 634, str: '01/07/2026' },
      { x: 197, right: 205, y: 634, str: '43' },
      { x: 217, right: 390, y: 634, str: 'Pag MAESTRO Carta 99999999 01.07.26 00:14 in EUR' },
      { x: 480, right: 500, y: 634, str: '2,99 €' },
      { x: 217, right: 330, y: 624, str: 'esercente GOOGLE*GOOGLE ONE' },
      // Movimento 2: Entrata stipendio con dettaglio sotto
      { x: 50, right: 88, y: 600, str: '27/07/2026' },
      { x: 120, right: 158, y: 600, str: '27/07/2026' },
      { x: 197, right: 205, y: 600, str: '27' },
      { x: 217, right: 390, y: 600, str: 'Emolumenti del 27.07.26 da AZIENDA ESEMPIO SPA' },
      { x: 526, right: 560, y: 600, str: '1.850,00 €' },
      { x: 217, right: 340, y: 590, str: 'per STIPENDIO MESE DI LUGLIO 2026' },
      // Movimento 3 vicino al fondo pagina con testo verticale laterale (x=23)
      { x: 23, right: 38, y: 114, str: '-' },
      { x: 50, right: 88, y: 114, str: '28/07/2026' },
      { x: 120, right: 158, y: 114, str: '27/07/2026' },
      { x: 197, right: 205, y: 114, str: '43' },
      { x: 217, right: 390, y: 114, str: 'Pag MAESTRO Carta 99999999 27.07.26 19:00 in EUR' },
      { x: 476, right: 500, y: 114, str: '25,00 €' },
      { x: 217, right: 310, y: 104, str: 'esercente LIDL 123' },
      // Saldo finale sotto all'ultimo movimento della tabella
      { x: 50, right: 150, y: 76, str: 'IL SALDO FINALE AL 30/09/2026' },
      { x: 521, right: 560, y: 78, str: '2.822,01 €' },
    ]

    const extracted = extractTransactionsFromPdfPages([page1])
    expect(extracted).toHaveLength(3)
    expect(extracted[0]).toEqual([
      '03/07/2026',
      'Pag MAESTRO Carta 99999999 01.07.26 00:14 in EUR esercente GOOGLE*GOOGLE ONE',
      '-2,99',
    ])
    expect(extracted[1]).toEqual([
      '27/07/2026',
      'Emolumenti del 27.07.26 da AZIENDA ESEMPIO SPA per STIPENDIO MESE DI LUGLIO 2026',
      '+1850,00',
    ])
    expect(extracted[2]).toEqual([
      '28/07/2026',
      'Pag MAESTRO Carta 99999999 27.07.26 19:00 in EUR esercente LIDL 123',
      '-25,00',
    ])

    // Verifica integrazione completa con buildPreviewRows e regole
    const preview = buildPreviewRows(
      [['Data', 'Descrizione', 'Importo'], ...extracted],
      {
        skipRows: 0,
        dateCol: 0,
        descCol: 1,
        amountMode: 'single',
        amountCol: 2,
        incomeCol: null,
        expenseCol: null,
        dateFormat: 'DD/MM/YYYY',
      },
      buildPresetRules(),
      new Map(),
    )

    expect(preview).toHaveLength(3)
    expect(preview[0]).toMatchObject({
      type: 'expense',
      amountCents: 299,
      customName: 'GOOGLE*GOOGLE ONE',
      categoryId: 'cat-abbonamenti',
    })
    expect(preview[1]).toMatchObject({
      type: 'income',
      amountCents: 185000,
      categoryId: 'inc-stipendio',
    })
    expect(preview[2]).toMatchObject({
      type: 'expense',
      amountCents: 2500,
      customName: 'LIDL 123',
      categoryId: 'cat-spesa',
    })
  })
})
