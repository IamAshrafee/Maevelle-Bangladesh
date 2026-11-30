'use client';
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <main>
      <section className="catalog-message error-state">
        <h1>Storefront temporarily unavailable</h1>
        <p>We could not load this page. Your information is safe; please try again.</p>
        <button type="button" onClick={retry}>
          Try again
        </button>
      </section>
    </main>
  );
}
