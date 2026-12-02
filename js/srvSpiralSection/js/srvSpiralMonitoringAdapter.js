"use strict";
/**
 * SpiralMonitoringAdapter.js
 *
 * Примитивный адаптер мониторинга моторесурса спиральной секции (srvSpiralSection).
 * Инкапсулирует прямую запись инкрементов моторесурса в каналы ProxyChannel:
 * - monLift: метры перемещения лифта
 * - monSpirals: { Cell, Rots } выдача со спиралей
 * - monBox: циклы открытия/закрытия отсека выдачи
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpiralMonitoringAdapter = void 0;

class SpiralMonitoringAdapter {
    #_ProxyCh;
    #_Channels;

    constructor({ ProxyCh, channels = {} } = {}) {
        if (!ProxyCh) {
            throw new Error('SpiralMonitoringAdapter: ProxyCh обязателен');
        }
        this.#_ProxyCh = ProxyCh;
        this.#_Channels = channels;
    }

    /**
     * Записывает перемещение лифта на заданное расстояние (по умолчанию 0.15 м).
     * @param {number} [distance=0.15]
     */
    RecordLevelPassed(distance = 0.15) {
        if (this.#_Channels.monLift) {
            this.#_ProxyCh.SetValue(this.#_Channels.monLift, distance);
        }
    }

    /**
     * Алиас для RecordLevelPassed (для совместимости)
     * @param {number} [distance=0.15]
     */
    RecordLiftOperation(distance = 0.15) {
        this.RecordLevelPassed(distance);
    }

    /**
     * Записывает факт выдачи товара из ячейки спирали.
     * @param {number} cell
     * @param {number} [rots=1]
     */
    RecordCellDispense(cell, rots = 1) {
        if (this.#_Channels.monSpirals) {
            this.#_ProxyCh.SetValue(this.#_Channels.monSpirals, { Cell: cell, Rots: rots });
        }
    }

    /**
     * Записывает срабатывание люка/отсека выдачи (по умолчанию 1).
     * @param {number} [value=1]
     */
    RecordBox(value = 1) {
        if (this.#_Channels.monBox) {
            this.#_ProxyCh.SetValue(this.#_Channels.monBox, value);
        }
    }

    RecordBoxDoor(value = 1) {
        this.RecordBox(value);
    }

    RecordBoxLock(value = 1) {
        this.RecordBox(value);
    }
}

exports.SpiralMonitoringAdapter = SpiralMonitoringAdapter;
exports.default = SpiralMonitoringAdapter;
module.exports = {
    SpiralMonitoringAdapter,
    default: SpiralMonitoringAdapter,
};
