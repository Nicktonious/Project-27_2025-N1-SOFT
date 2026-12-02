const { randomUUID } = require('node:crypto');

/**
 * @typedef {import('../../srvStatesController/js/srvSectionStateController').default} StatesController
 */

/*const COMMANDS = {
    GetItem: 'GetItem', //– запрос на выдачу ТМЦ из указанных ячеек;
    GetAll: 'GetAll', // – выдача ТМЦ, открытие всех ячеек (массив Cells в данном случае не учитывается);
    SetItem: 'SetItem', // – загрузка ТМЦ в указанные ячейки;
    SetAll: 'SetAll', // – загрузка ТМЦ во все ячейки по загруженной конфигурации;
    GetStatus: 'GetStatus',// – получение статуса аппарата;
    GetWeight: 'GetWeight', 
    Reboot: 'Reboot', //– перезагрузка аппарата;
    SetConfig: 'SetConfig', ///– загрузка конфигурационного файла;
    Maintenance: 'Maintenance', //– перевод аппарата в режим обслуживания
}*/

class ClassProxySection {
    /**
     * @param {object} param0
     * @param {StatesController} param0.StateController
     */
    constructor({ StateController }) {
        if (!StateController) {
            throw new Error('ClassProxySection: StateController is required');
        }
        /** @type {StatesController} */
        this._StateController = StateController;
    }

    /**
     * Базовые топики конфигурации, формируемые из StatesController.Machine.Config.
     * @returns {Array<{ topic: string, payload: any }>}
     */
    get BaseTopics() {
        const sections = this._StateController.Machine.Config.Sections;
        return [
            {
                topic: 'Machine/Sections',
                payload: sections.map(section => ({ id: section.ID })),
            },
        ];
    }

    /**
     * Входные топики команд, на которые подписывается модуль.
     * @returns {string[]}
     */
    get InputTopics() {
        return ['Machine/Command'];
    }

    /**
     * Маршрутизирует заказы транзакции ответственным секциям или формирует FAIL-ответы.
     * @param {object} param0
     * @param {import("./Messages").Transaction} param0.Transaction
     * @returns {{ commands: Array<{ section: string, order: import('./Messages').Order }>, responses: Array<import('./Messages').Response> }}
     */
    ProcessTransaction({ Transaction }) {
        const commands = [];
        const responses = [];
        const orders = Transaction?.Orders ?? [];
        const globalAllowed = this.GlobalStateAllowsCommand();

        for (const order of orders) {
            if (globalAllowed && this.IsSectionAvailable(order?.Target)) {
                commands.push({ section: order.Target.id, order });
            } else {
                responses.push(...this._createFailResponses(Transaction, order));
            }
        }

        return { commands, responses };
    }

    /**
     * Формирует FAIL-ответы для заказа (по каждой ячейке или без Cell).
     * @param {import("./Messages").Transaction} Transaction
     * @param {import("./Messages").Order} order
     * @returns {Array<import("./Messages").Response>}
     */
    _createFailResponses(Transaction, order) {
        const cells = Array.isArray(order?.Cells) && order.Cells.length > 0
            ? order.Cells
            : [undefined];

        return cells.map(Cell => this.CreateResponse({
            Transaction,
            Target: order?.Target,
            Cell,
        }));
    }

    /**
     * Обрабатывает ответ от секции и готовит сообщение для публикации.
     * @param {object} param0
     * @param {import("./HiLvlMessages").Response} param0.Response
     */
    ProcessResponse({ Response }) {
        if (this.GetSectionIndexById(Response?.Target?.id) !== -1) {
            return { topic: 'Machine/Response', payload: Response };
        }
    }

    /**
     * Возвращает индекс секции в Config.Sections / States.Sections по id.
     * @param {string | undefined} sectionId
     * @returns {number}
     */
    GetSectionIndexById(sectionId) {
        if (sectionId === undefined || sectionId === null) return -1;
        return this._StateController.Machine.Config.Sections.findIndex(
            section => section.ID === sectionId
        );
    }

    /**
     * Ищет конфигурацию секции строго по tag.id.
     * @param {import("./Messages").TypeTarget} tag
     * @returns {object | undefined}
     */
    GetSectionByTarget(tag) {
        const sectionIndex = this.GetSectionIndexById(tag?.id);
        if (sectionIndex === -1) return undefined;
        return this._StateController.Machine.Config.Sections[sectionIndex];
    }

    /**
     * Определяет индекс шины питания для указанной секции из Config.Power.Bus.
     * @param {object} sectionConfig
     * @returns {number}
     */
    GetBusIndexForSection(sectionConfig) {
        const buses = this._StateController.Machine.Config.Power?.Bus ?? [];

        if (typeof sectionConfig?.PowerBus === 'number') {
            return sectionConfig.PowerBus >= 0 && sectionConfig.PowerBus < buses.length
                ? sectionConfig.PowerBus
                : -1;
        }
        if (typeof sectionConfig?.PowerBus === 'string') {
            return buses.findIndex(bus => bus.ID === sectionConfig.PowerBus);
        }

        return -1;
    }

    /**
     * Проверяет доступность секции по target.id, её состояния и шины питания.
     * @param {import("./Messages").TypeTarget} target
     * @returns {boolean}
     */
    IsSectionAvailable(target) {
        const sectionIndex = this.GetSectionIndexById(target?.id);
        if (sectionIndex === -1) return false;
        if (!this.SectionStateAllowsCommand(sectionIndex)) return false;

        const sectionConfig = this._StateController.Machine.Config.Sections[sectionIndex];
        if (sectionConfig.PowerBus !== undefined && sectionConfig.PowerBus !== null) {
            const busIndex = this.GetBusIndexForSection(sectionConfig);
            if (busIndex === -1 || !this.SectionBusAllowsCommand(busIndex)) return false;
        }

        return true;
    }

    /**
     * Формирует транзакцию от HID-устройства (QR/RFID).
     * @param {object} param0
     * @returns {object | undefined}
     */
    ProcessHID(param0) {
        const { type, barcode } = param0 ?? {};
        if (typeof type !== 'string') return;

        const normalizedType = type.toLowerCase();
        if (!['qr', 'rfid'].includes(normalizedType)) return;

        return {
            topic: `Machine/${type.toUpperCase()}`,
            payload: {
                Transaction: {
                    ID: randomUUID(),
                    Timestamp: Date.now(),
                    User: {},
                    Source: `Lo-level - ${type.toUpperCase()}`,
                    Target: {
                        id: this._StateController.Machine.Config.Global.ID,
                    },
                    Order: { barcode },
                },
            },
        };
    }

    FilterResp(com, resp) {
        return com.ID == resp.ParentID;
    }

    /**
     * @param {object} param0
     * @param {import("./Messages").Transaction} param0.Transaction
     * @param {import('./Messages').TypeTarget} param0.Target
     * @param {import('./Messages').Cell} [param0.Cell]
     * @returns {import("./Messages").Response}
     */
    CreateResponse({ Transaction, Target, Cell }) {
        return {
            Response: {
                ID: randomUUID(),
                ParentID: Transaction?.ID,
                Timestamp: Date.now(),
                Target,
                Cell,
                Result: 'FAIL',
            },
        };
    }

    GlobalStateAllowsCommand() {
        const globalState = this._StateController.Machine.States.Global;
        return (
            globalState.Mode === 'RUNNING' &&
            globalState.Status !== 'ERROR' &&
            globalState.Action !== 'BLOCKED'
        );
    }

    SectionStateAllowsCommand(sectionIndex) {
        const sectionState = this._StateController.Machine.States.Sections[sectionIndex];
        if (!sectionState) return false;
        if (sectionState.IsAvailable !== 'YES') return false;
        if (sectionState.Action && sectionState.Action !== 'IDLE') return false;
        return sectionState.Status === 'IDLE' || sectionState.Status === 'OK';
    }

    SectionBusAllowsCommand(busIndex) {
        const busState = this._StateController.Machine.States.Bus[busIndex];
        if (!busState) return false;
        return busState.Voltage === 'OK' && busState.Current === 'OK';
    }
}

module.exports = ClassProxySection;
