const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const ClassProxySection = require('../js/srvProxySection');

/**
 * Создаёт мок StateController с валидным базовым состоянием (Global, Sections, Bus).
 * @param {object} [overrides]
 */
function createStateController({ global = {}, sections = [], bus = [], configSections, configBus } = {}) {
    return {
        Machine: {
            Config: {
                Global: { ID: 'machine-1' },
                Sections: configSections ?? [
                    { ID: 'sec-1', PowerBus: 'bus-1' },
                    { ID: 'sec-2', PowerBus: 1 },
                ],
                Power: {
                    Bus: configBus ?? [
                        { ID: 'bus-1' },
                        { ID: 'bus-2' },
                    ],
                },
            },
            States: {
                Global: {
                    Mode: 'RUNNING',
                    Status: 'OK',
                    Action: 'IDLE',
                    ...global,
                },
                Sections: sections.length > 0 ? sections : [
                    { IsAvailable: 'YES', Action: 'IDLE', Status: 'IDLE' },
                    { IsAvailable: 'YES', Action: 'IDLE', Status: 'OK' },
                ],
                Bus: bus.length > 0 ? bus : [
                    { Voltage: 'OK', Current: 'OK' },
                    { Voltage: 'OK', Current: 'OK' },
                ],
            },
        },
    };
}

function createTransaction(orders) {
    return {
        ID: 'tx-1',
        Orders: orders,
    };
}

function assertAllFail(result, expectedCount) {
    assert.equal(result.commands.length, 0);
    assert.equal(result.responses.length, expectedCount);
    for (const item of result.responses) {
        assert.equal(item.Response.Result, 'FAIL');
    }
}

describe('ClassProxySection: отказ команд при блокирующих состояниях', () => {
    it('выбрасывает ошибку при создании без StateController', () => {
        assert.throws(() => new ClassProxySection({}), /StateController is required/);
    });

    it('пропускает команды, когда Global, Section и Bus в рабочем состоянии', () => {
        const proxy = new ClassProxySection({ StateController: createStateController() });
        const result = proxy.ProcessTransaction({
            Transaction: createTransaction([
                { Target: { id: 'sec-1' }, Command: 'GetItem', Cells: [{ row: 1, column: 1 }] },
                { Target: { id: 'sec-2' }, Command: 'GetStatus' },
            ]),
        });

        assert.equal(result.commands.length, 2);
        assert.equal(result.responses.length, 0);
    });

    describe('блокировка на уровне States.Global', () => {
        const blockingGlobalCases = [
            { name: 'Mode !== RUNNING (IDLE)', global: { Mode: 'IDLE' } },
            { name: 'Mode !== RUNNING (SERVICE)', global: { Mode: 'SERVICE' } },
            { name: 'Status === ERROR', global: { Status: 'ERROR' } },
            { name: 'Action === BLOCKED', global: { Action: 'BLOCKED' } },
        ];

        for (const testCase of blockingGlobalCases) {
            it(`возвращает FAIL при ${testCase.name}`, () => {
                const proxy = new ClassProxySection({
                    StateController: createStateController({ global: testCase.global }),
                });
                const result = proxy.ProcessTransaction({
                    Transaction: createTransaction([
                        { Target: { id: 'sec-1' }, Command: 'GetItem', Cells: [{ row: 1, column: 1 }] },
                        { Target: { id: 'sec-2' }, Command: 'GetStatus' },
                    ]),
                });

                assertAllFail(result, 2);
            });
        }
    });

    describe('недоступность секции (Target и States.Sections)', () => {
        it('возвращает FAIL, если Target.id отсутствует или не найден в Config.Sections', () => {
            const proxy = new ClassProxySection({ StateController: createStateController() });
            const result = proxy.ProcessTransaction({
                Transaction: createTransaction([
                    { Target: {}, Command: 'GetStatus' },
                    { Target: { id: 'unknown-sec' }, Command: 'GetStatus' },
                ]),
            });

            assertAllFail(result, 2);
        });

        const blockingSectionCases = [
            { name: 'IsAvailable !== YES', state: { IsAvailable: 'NO', Action: 'IDLE', Status: 'IDLE' } },
            { name: 'Action !== IDLE', state: { IsAvailable: 'YES', Action: 'DISPENSING', Status: 'IDLE' } },
            { name: 'Status === ERROR', state: { IsAvailable: 'YES', Action: 'IDLE', Status: 'ERROR' } },
        ];

        for (const testCase of blockingSectionCases) {
            it(`возвращает FAIL при ${testCase.name}`, () => {
                const proxy = new ClassProxySection({
                    StateController: createStateController({
                        sections: [
                            testCase.state,
                            { IsAvailable: 'YES', Action: 'IDLE', Status: 'OK' },
                        ],
                    }),
                });
                const result = proxy.ProcessTransaction({
                    Transaction: createTransaction([
                        { Target: { id: 'sec-1' }, Command: 'GetItem', Cells: [{ row: 1, column: 1 }] },
                    ]),
                });

                assertAllFail(result, 1);
            });
        }

        it('возвращает FAIL, если состояние секции отсутствует в States.Sections', () => {
            const stateController = createStateController();
            stateController.Machine.States.Sections = [];
            const proxy = new ClassProxySection({ StateController: stateController });

            const result = proxy.ProcessTransaction({
                Transaction: createTransaction([
                    { Target: { id: 'sec-1' }, Command: 'GetStatus' },
                ]),
            });

            assertAllFail(result, 1);
        });
    });

    describe('блокировка по шине питания (States.Bus)', () => {
        it('возвращает FAIL, если PowerBus секции не найден (строковый id или числовой индекс)', () => {
            const proxy = new ClassProxySection({
                StateController: createStateController({
                    configSections: [
                        { ID: 'sec-1', PowerBus: 'missing-bus' },
                        { ID: 'sec-2', PowerBus: 99 },
                    ],
                }),
            });

            const result = proxy.ProcessTransaction({
                Transaction: createTransaction([
                    { Target: { id: 'sec-1' }, Command: 'GetStatus' },
                    { Target: { id: 'sec-2' }, Command: 'GetStatus' },
                ]),
            });

            assertAllFail(result, 2);
        });

        const blockingBusCases = [
            { name: 'Bus.Voltage !== OK', busState: { Voltage: 'ERROR', Current: 'OK' } },
            { name: 'Bus.Current !== OK', busState: { Voltage: 'OK', Current: 'OVERLOAD' } },
        ];

        for (const testCase of blockingBusCases) {
            it(`возвращает FAIL при ${testCase.name}`, () => {
                const proxy = new ClassProxySection({
                    StateController: createStateController({
                        bus: [
                            testCase.busState,
                            { Voltage: 'OK', Current: 'OK' },
                        ],
                    }),
                });
                const result = proxy.ProcessTransaction({
                    Transaction: createTransaction([
                        { Target: { id: 'sec-1' }, Command: 'GetItem', Cells: [{ row: 1, column: 1 }] },
                    ]),
                });

                assertAllFail(result, 1);
            });
        }
    });

    describe('формирование FAIL-ответов по ячейкам и смешанные транзакции', () => {
        it('формирует FAIL-ответ на каждую ячейку заказа и один FAIL без Cell для сервисной команды', () => {
            const proxy = new ClassProxySection({
                StateController: createStateController({ global: { Mode: 'IDLE' } }),
            });

            const result = proxy.ProcessTransaction({
                Transaction: createTransaction([
                    {
                        Target: { id: 'sec-1' },
                        Command: 'GetItem',
                        Cells: [{ row: 1, column: 1 }, { row: 1, column: 2 }],
                    },
                    {
                        Target: { id: 'sec-2' },
                        Command: 'GetStatus',
                    },
                ]),
            });

            assertAllFail(result, 3);
            assert.deepEqual(result.responses[0].Response.Cell, { row: 1, column: 1 });
            assert.deepEqual(result.responses[1].Response.Cell, { row: 1, column: 2 });
            assert.equal(result.responses[2].Response.Cell, undefined);
        });

        it('маршрутизирует доступную секцию и возвращает FAIL для заблокированной по шине', () => {
            const proxy = new ClassProxySection({
                StateController: createStateController({
                    bus: [
                        { Voltage: 'ERROR', Current: 'OK' },
                        { Voltage: 'OK', Current: 'OK' },
                    ],
                }),
            });

            const result = proxy.ProcessTransaction({
                Transaction: createTransaction([
                    { Target: { id: 'sec-1' }, Command: 'GetItem', Cells: [{ row: 1, column: 1 }] },
                    { Target: { id: 'sec-2' }, Command: 'GetStatus' },
                ]),
            });

            assert.equal(result.commands.length, 1);
            assert.equal(result.commands[0].section, 'sec-2');
            assert.equal(result.responses.length, 1);
            assert.equal(result.responses[0].Response.Result, 'FAIL');
        });
    });
});
