export function migrateGardenV1ToV2(gardenV1) {
  if (gardenV1?.version !== 1 || !Array.isArray(gardenV1.plants)) {
    throw new TypeError('Cannot migrate garden: expected version 1 with a plants array')
  }

  const plants = Array.from(gardenV1.plants, (plant, index) => {
    // Match the structural checks in the v1 loader.
    if (
      typeof plant?.id !== 'string' ||
      typeof plant.cropId !== 'string' ||
      typeof plant.sowDate !== 'string' ||
      !plant.doneTasks ||
      typeof plant.doneTasks !== 'object' ||
      !Array.isArray(plant.notes)
    ) {
      throw new TypeError(`Cannot migrate garden: invalid v1 plant at index ${index}`)
    }

    return {
      id: plant.id,
      cropId: plant.cropId,
      ...(Object.hasOwn(plant, 'name') ? { name: plant.name } : {}),
      sowDate: plant.sowDate,
      doneTasks: plant.doneTasks,
      notes: plant.notes,
      planting: {
        mode: 'legacy',
        confirmedOn: null,
        firstMoisture: 'unknown',
      },
      growth: { checks: [], skippedActions: {} },
      moisture: { checks: [], waterings: [] },
      health: { assessments: [], issues: [] },
      harvest: { readyConfirmedOn: null, collections: [] },
    }
  })

  return structuredClone({
    version: 2,
    ...(Object.hasOwn(gardenV1, 'userName') ? { userName: gardenV1.userName } : {}),
    plants,
  })
}
