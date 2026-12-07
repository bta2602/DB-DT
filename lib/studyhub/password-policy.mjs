export const passwordMinLength = 6;
export const passwordMaxLength = 128;
export const passwordPattern = String.raw`(?=.*[A-Z])(?=.*[0-9])(?=.*[\p{P}\p{S}]).{6,}`;
export const passwordHint =
  'От 6 до 128 символов. Добавьте заглавную латинскую букву, цифру и специальный знак.';
const requiredCharacters = new RegExp('^(?:' + passwordPattern + ')$', 'u');

export function meetsPasswordPolicy(value) {
  return (
    typeof value === 'string' && value.length <= passwordMaxLength && requiredCharacters.test(value)
  );
}
