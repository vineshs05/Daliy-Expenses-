export type Split = { mode: 'equal' | 'custom'; people: { name: string; amount: string }[] };
export function moneyUnits(value: string) {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value))
    throw new Error('Enter an amount with at most two decimal places.');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}
export function moneyText(value: bigint) {
  return `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
}
export function buildSplit(amount: string, mode: Split['mode'], people: Split['people']): Split {
  const total = moneyUnits(amount);
  if (total <= 0n) throw new Error('Amount must be greater than zero.');
  if (people.length < 2 || people.length > 20) throw new Error('Add between 2 and 20 people.');
  const count = BigInt(people.length);
  const result = people.map((person, i) => {
    const name = person.name.trim();
    if (!name || name.length > 80)
      throw new Error('Enter a name for everyone (up to 80 characters).');
    return {
      name,
      amount:
        mode === 'equal'
          ? moneyText(total / count + (BigInt(i) < total % count ? 1n : 0n))
          : moneyText(moneyUnits(person.amount)),
    };
  });
  if (result.reduce((sum, p) => sum + moneyUnits(p.amount), 0n) !== total)
    throw new Error('The shares must add up to the expense amount.');
  return { mode, people: result };
}
export async function validateReceipt(file: File) {
  if (file.size > 5 * 1024 * 1024)
    throw new Error('Choose a receipt smaller than or equal to 5 MB.');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  const webp =
    new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
    new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP';
  if (!(
    (file.type === 'image/jpeg' && jpeg) ||
    (file.type === 'image/png' && png) ||
    (file.type === 'image/webp' && webp)
  ))
    throw new Error('Choose a valid JPEG, PNG or WebP image.');
}
