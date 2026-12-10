import type { SpeseDatabase } from './database'
import type { Category, FlowKind } from './types'
import { getVaultSession } from './vaultSession'

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export async function createMacroCategory(
  database: SpeseDatabase,
  params: { name: string; kind: FlowKind; color: string },
): Promise<Category> {
  const trimmed = params.name.trim()
  if (!trimmed) throw new Error('Il nome della categoria è obbligatorio')

  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const macros = data.categories.filter(
      (c) => c.kind === params.kind && c.parentId === null,
    )
    const maxOrder = macros.reduce((max, c) => Math.max(max, c.sortOrder), -1)
    const category: Category = {
      id: makeId('cat'),
      name: trimmed,
      kind: params.kind,
      parentId: null,
      color: params.color,
      sortOrder: maxOrder + 1,
      monthlyBudgetCents: null,
    }
    await session.commitEncryptedData({
      ...data,
      categories: [...data.categories, category],
    })
    return category
  }

  const allOfKind = await database.categories.where('kind').equals(params.kind).toArray()
  const macros = allOfKind.filter((c) => c.parentId === null)
  const maxOrder = macros.reduce((max, c) => Math.max(max, c.sortOrder), -1)

  const category: Category = {
    id: makeId('cat'),
    name: trimmed,
    kind: params.kind,
    parentId: null,
    color: params.color,
    sortOrder: maxOrder + 1,
    monthlyBudgetCents: null,
  }
  await database.categories.add(category)
  await session?.reloadFromDexie()
  return category
}

export async function createSubcategory(
  database: SpeseDatabase,
  params: { name: string; parentId: string },
): Promise<Category> {
  const trimmed = params.name.trim()
  if (!trimmed) throw new Error('Il nome della sottocategoria è obbligatorio')

  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const parent = data.categories.find((c) => c.id === params.parentId)
    if (!parent || parent.parentId !== null) {
      throw new Error('Macrocategoria genitore non trovata')
    }
    const children = data.categories.filter((c) => c.parentId === parent.id)
    const maxOrder = children.reduce((max, c) => Math.max(max, c.sortOrder), -1)
    const sub: Category = {
      id: makeId('sub'),
      name: trimmed,
      kind: parent.kind,
      parentId: parent.id,
      color: parent.color,
      sortOrder: maxOrder + 1,
      monthlyBudgetCents: null,
    }
    await session.commitEncryptedData({
      ...data,
      categories: [...data.categories, sub],
    })
    return sub
  }

  const parent = await database.categories.get(params.parentId)
  if (!parent || parent.parentId !== null) {
    throw new Error('Macrocategoria genitore non trovata')
  }

  const children = await database.categories
    .where('parentId')
    .equals(parent.id)
    .toArray()
  const maxOrder = children.reduce((max, c) => Math.max(max, c.sortOrder), -1)

  const sub: Category = {
    id: makeId('sub'),
    name: trimmed,
    kind: parent.kind,
    parentId: parent.id,
    color: parent.color,
    sortOrder: maxOrder + 1,
    monthlyBudgetCents: null,
  }
  await database.categories.add(sub)
  await session?.reloadFromDexie()
  return sub
}

export async function renameCategory(
  database: SpeseDatabase,
  id: string,
  newName: string,
): Promise<void> {
  const trimmed = newName.trim()
  if (!trimmed) throw new Error('Il nome non può essere vuoto')

  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      categories: data.categories.map((c) =>
        c.id === id ? { ...c, name: trimmed } : c,
      ),
    })
    return
  }

  await database.categories.update(id, { name: trimmed })
  await session?.reloadFromDexie()
}

export async function updateMacroColor(
  database: SpeseDatabase,
  macroId: string,
  color: string,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      categories: data.categories.map((c) =>
        c.id === macroId || c.parentId === macroId ? { ...c, color } : c,
      ),
    })
    return
  }

  await database.transaction('rw', database.categories, async () => {
    await database.categories.update(macroId, { color })
    const children = await database.categories.where('parentId').equals(macroId).toArray()
    for (const child of children) {
      await database.categories.update(child.id, { color })
    }
  })
  await session?.reloadFromDexie()
}

export async function moveSubcategory(
  database: SpeseDatabase,
  subcategoryId: string,
  newParentId: string,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const sub = data.categories.find((c) => c.id === subcategoryId)
    const newParent = data.categories.find((c) => c.id === newParentId)
    if (!sub || sub.parentId === null) {
      throw new Error('Sottocategoria non valida')
    }
    if (!newParent || newParent.parentId !== null || newParent.kind !== sub.kind) {
      throw new Error('Macrocategoria di destinazione non valida')
    }
    const targetChildren = data.categories.filter((c) => c.parentId === newParent.id)
    const maxOrder = targetChildren.reduce((max, c) => Math.max(max, c.sortOrder), -1)
    const now = Date.now()

    await session.commitEncryptedData({
      ...data,
      categories: data.categories.map((c) =>
        c.id === sub.id
          ? {
              ...c,
              parentId: newParent.id,
              color: newParent.color,
              sortOrder: maxOrder + 1,
            }
          : c,
      ),
      transactions: data.transactions.map((tx) =>
        tx.subcategoryId === sub.id
          ? { ...tx, categoryId: newParent.id, updatedAt: now }
          : tx,
      ),
      rules: data.rules.map((r) =>
        r.subcategoryId === sub.id ? { ...r, categoryId: newParent.id } : r,
      ),
    })
    return
  }

  await database.transaction(
    'rw',
    database.categories,
    database.transactions,
    database.rules,
    async () => {
      const sub = await database.categories.get(subcategoryId)
      const newParent = await database.categories.get(newParentId)
      if (!sub || sub.parentId === null) {
        throw new Error('Sottocategoria non valida')
      }
      if (!newParent || newParent.parentId !== null || newParent.kind !== sub.kind) {
        throw new Error('Macrocategoria di destinazione non valida')
      }

      const targetChildren = await database.categories
        .where('parentId')
        .equals(newParent.id)
        .toArray()
      const maxOrder = targetChildren.reduce((max, c) => Math.max(max, c.sortOrder), -1)

      await database.categories.update(sub.id, {
        parentId: newParent.id,
        color: newParent.color,
        sortOrder: maxOrder + 1,
      })

      const affectedTx = await database.transactions
        .where('subcategoryId')
        .equals(sub.id)
        .toArray()
      for (const tx of affectedTx) {
        await database.transactions.update(tx.id, {
          categoryId: newParent.id,
          updatedAt: Date.now(),
        })
      }

      const affectedRules = await database.rules
        .filter((r) => r.subcategoryId === sub.id)
        .toArray()
      for (const rule of affectedRules) {
        await database.rules.update(rule.id, { categoryId: newParent.id })
      }
    },
  )
  await session?.reloadFromDexie()
}

export async function countTransactionsUsingCategory(
  database: SpeseDatabase,
  categoryId: string,
): Promise<number> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const cat = data.categories.find((c) => c.id === categoryId)
    if (!cat) return 0
    if (cat.parentId === null) {
      return data.transactions.filter((t) => t.categoryId === categoryId).length
    }
    return data.transactions.filter((t) => t.subcategoryId === categoryId).length
  }

  const cat = await database.categories.get(categoryId)
  if (!cat) return 0
  if (cat.parentId === null) {
    return database.transactions.where('categoryId').equals(categoryId).count()
  }
  return database.transactions.where('subcategoryId').equals(categoryId).count()
}

export async function deleteCategoryAndUncategorize(
  database: SpeseDatabase,
  categoryId: string,
): Promise<number> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    const target = data.categories.find((c) => c.id === categoryId)
    if (!target) return 0
    const now = Date.now()
    let movedCount = 0

    if (target.parentId === null) {
      const childIds = new Set(
        data.categories.filter((c) => c.parentId === target.id).map((c) => c.id),
      )
      const nextTransactions = data.transactions.map((tx) => {
        if (tx.categoryId !== target.id) return tx
        movedCount++
        return {
          ...tx,
          categoryId: null,
          subcategoryId: null,
          status: tx.status === 'ignored' ? ('ignored' as const) : ('uncategorized' as const),
          updatedAt: now,
        }
      })
      const nextRules = data.rules.filter(
        (r) =>
          r.categoryId !== target.id &&
          !(r.subcategoryId !== null && childIds.has(r.subcategoryId)),
      )
      const nextCategories = data.categories.filter(
        (c) => c.id !== target.id && !childIds.has(c.id),
      )
      await session.commitEncryptedData({
        ...data,
        categories: nextCategories,
        transactions: nextTransactions,
        rules: nextRules,
      })
    } else {
      const nextTransactions = data.transactions.map((tx) => {
        if (tx.subcategoryId !== target.id) return tx
        movedCount++
        return { ...tx, subcategoryId: null, updatedAt: now }
      })
      const nextRules = data.rules.map((r) =>
        r.subcategoryId === target.id ? { ...r, subcategoryId: null } : r,
      )
      const nextCategories = data.categories.filter((c) => c.id !== target.id)
      await session.commitEncryptedData({
        ...data,
        categories: nextCategories,
        transactions: nextTransactions,
        rules: nextRules,
      })
    }
    return movedCount
  }

  let movedCount = 0

  await database.transaction(
    'rw',
    database.categories,
    database.transactions,
    database.rules,
    async () => {
      const target = await database.categories.get(categoryId)
      if (!target) return

      if (target.parentId === null) {
        const children = await database.categories.where('parentId').equals(target.id).toArray()
        const childIds = children.map((c) => c.id)

        const affectedTx = await database.transactions
          .where('categoryId')
          .equals(target.id)
          .toArray()
        movedCount = affectedTx.length
        for (const tx of affectedTx) {
          await database.transactions.update(tx.id, {
            categoryId: null,
            subcategoryId: null,
            status: tx.status === 'ignored' ? 'ignored' : 'uncategorized',
            updatedAt: Date.now(),
          })
        }

        await database.rules
          .filter((r) => r.categoryId === target.id || (r.subcategoryId !== null && childIds.includes(r.subcategoryId)))
          .delete()

        await database.categories.bulkDelete([target.id, ...childIds])
      } else {
        const affectedTx = await database.transactions
          .where('subcategoryId')
          .equals(target.id)
          .toArray()
        movedCount = affectedTx.length
        for (const tx of affectedTx) {
          await database.transactions.update(tx.id, {
            subcategoryId: null,
            updatedAt: Date.now(),
          })
        }

        await database.rules.filter((r) => r.subcategoryId === target.id).modify({
          subcategoryId: null,
        })

        await database.categories.delete(target.id)
      }
    },
  )

  await session?.reloadFromDexie()
  return movedCount
}

export async function updateCategoryBudget(
  database: SpeseDatabase,
  categoryId: string,
  monthlyBudgetCents: number | null,
): Promise<void> {
  const session = getVaultSession(database)
  if (session?.isEncryptedActive()) {
    const data = session.getUnlockedData()
    await session.commitEncryptedData({
      ...data,
      categories: data.categories.map((c) =>
        c.id === categoryId ? { ...c, monthlyBudgetCents } : c,
      ),
    })
    return
  }

  await database.categories.update(categoryId, { monthlyBudgetCents })
  await session?.reloadFromDexie()
}
