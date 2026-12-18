/* eslint-disable @next/next/no-img-element */
// Both files load; the theme shows one, so there is no flash and no client code.
export function Logo() {
  return (
    <>
      <img src="/brand/logo-light.svg" alt="PhotoHouse" width={621} height={112} className="h-6 w-auto dark:hidden" />
      <img src="/brand/logo-dark.svg" alt="PhotoHouse" width={621} height={112} className="hidden h-6 w-auto dark:block" />
    </>
  );
}
