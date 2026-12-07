/**
 * @typedef {Object} TypeTimer
 * @property {(timeoutMs?: number) => TypeTimer} set
 * @property {() => TypeTimer} clear
 * @property {(timeoutMs?: number) => TypeTimer} reset
 * @property {() => boolean} isActive
 */

/**
 * Создает управляемый таймер.
 *
 * @param {Function} cb - Колбэк, вызываемый по таймауту
 * @param {number} timeoutMs - Таймаут по умолчанию
 * @returns {TypeTimer}
 */
const CreateTimer = (cb, timeoutMs) => {
    if (typeof cb !== 'function') {
        throw new TypeError('cb must be a function');
    }

    if (typeof timeoutMs !== 'number' || timeoutMs < 0) {
        throw new TypeError('timeoutMs must be a non-negative number');
    }

    /** @type {NodeJS.Timeout | null} */
    let timer = null;

    const api = {
        set(t) {
            const delay = typeof t === 'number' ? t : timeoutMs;

            // предотвращаем множественный запуск
            if (timer) 
                clearTimeout(timer);
            

            timer = setTimeout(() => {
                timer = null;
                cb();
            }, delay);

            return api;
        },

        clear() {
            if (timer) {
                clearTimeout(timer);
                timer = null;
            }
            return api;
        },

        reset(t) {
            if (!timer) return
            return api.clear().set(t);
        },

        isActive() {
            return timer !== null;
        }
    };

    return api;
};

class ClassFault {
    constructor({ code, critical }) {
        this.code = code;
        this.critical = critical;
    }
}

/**
 * Проверяет, находятся ли два числа в пределах допустимой погрешности.
 * * @param {number} a - Первое значение
 * @param {number} b - Второе значение
 * @param {number} relTol - Относительный допуск (например, 0.05 для 5%)
 * @param {number} absTol - Абсолютный допуск (минимальный порог чувствительности, например 0.02)
 * @returns {boolean}
 */
function isWithinTolerance(a, b, relTol = 0.05, absTol = 0.08) {
    // Быстрая проверка на точное равенство (также обрабатывает Infinity === Infinity)
    if (a === b) return true;

    const diff = Math.abs(a - b);

    // Вычисляем допустимую погрешность как максимум из абсолютной и относительной
    const tolerance = Math.max(absTol, relTol * Math.max(Math.abs(a), Math.abs(b)));

    return diff <= tolerance;
}

class BitMask {
    constructor(capacity, reversed) {
        if (capacity <= 0 || capacity >= 64) {
            throw new Error("capacity must be in range 1..63");
        }

        this.capacity = capacity;
        this.mask = 0n;

        // Маска допустимых битов: например capacity=5 -> 0b11111
        this.fullMask = (1n << BigInt(capacity)) - 1n;
    }

    _checkIndex(i) {
        if (i < 0 || i >= this.capacity) {
            throw new RangeError(`index ${i} out of bounds`);
        }
    }

    // Установить бит в 1
    setUnlocked(i) {
        this._checkIndex(i);
        this.mask |= (1n << BigInt(i));
    }

    // Установить бит в 0
    setLocked(i) {
        this._checkIndex(i);
        this.mask &= ~(1n << BigInt(i));
    }

    // Все биты = 1 (в рамках capacity)
    unlockAll() {
        this.mask = this.fullMask;
    }

    // Все биты = 0
    lockAll() {
        this.mask = 0n;
    }

    // Проверка: заблокирован ли бит
    isLocked(i) {
        this._checkIndex(i);
        return ((this.mask >> BigInt(i)) & 1n) === 0n;
    }

    // Количество единичных битов
    get unlockedCount() {
        return this._popcount(this.mask);
    }

    // Количество нулевых битов в пределах capacity
    get lockedCount() {
        return this.capacity - this.unlockedCount;
    }

    // Быстрый popcount для BigInt
    _popcount(x) {
        let count = 0;
        while (x) {
            x &= (x - 1n);
            count++;
        }
        return count;
    }
}

const fs = require('fs');

class BufferedCsvWriter {
  constructor(filePath) {
    // Открываем поток на дозапись (флаг 'a' - append). 
    // Буферизация управляется Node.js автоматически (по умолчанию 64kb)
    this.stream = fs.createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });
  }

  write(data) {
    let line = '';

    if (Array.isArray(data)) {
      // Преобразуем массив в CSV-строку. Оборачиваем в кавычки значения с запятыми.
      line = data.map(item => {
        const str = String(item);
        return /[,"\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
      }).join(',') + '\n';
    } else if (typeof data === 'string') {
      // Если передана готовая строка, просто убеждаемся, что есть перенос на новую строку
      line = data.endsWith('\n') ? data : data + '\n';
    } else {
      throw new Error('Ожидается строка или массив');
    }

    // Записываем данные в буфер
    const canWrite = this.stream.write(line);

    // Если буфер переполнен (возвращено false), Node.js сам сбросит его на диск,
    // но при огромных объемах данных здесь можно реализовать ожидание события 'drain'
    return canWrite;
  }

  close() {
    return new Promise((resolve, reject) => {
      this.stream.end();
      this.stream.on('finish', resolve);
      this.stream.on('error', reject);
    });
  }
}

module.exports = { createTimer: CreateTimer, ClassFault, isWithinTolerance, BitMask, BufferedCsvWriter };