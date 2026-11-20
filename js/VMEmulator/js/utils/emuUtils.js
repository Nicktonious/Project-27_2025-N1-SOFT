const peekValueInRange = ([low, high]) =>
    Number.isFinite(high) ? Number(((low + high) / 2).toFixed(3)) : low + 1;

const getRangeAbove = ([low, high], delta = 0.05) =>
    Number.isFinite(high) ? Number((high + delta).toFixed(3)) : Number((low + delta).toFixed(3));

const getRangeBelow = ([low, high], delta = 0.05) =>
    Math.max(0, Number((low - delta).toFixed(3)));

module.exports = {
    peekValueInRange,
    getRangeAbove,
    getRangeBelow,
};
