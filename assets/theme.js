(() => {
  // 1. Hero Carousel
  document.querySelectorAll("[data-hero-carousel]").forEach((carousel) => {
    const slides = Array.from(carousel.querySelectorAll(".hero-slide"));
    const dots = Array.from(carousel.querySelectorAll(".hero-slide-controls button"));
    if (slides.length <= 1) return;

    let active = 0;
    let paused = false;
    let timer = null;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const setSlide = (nextIndex) => {
      active = (nextIndex + slides.length) % slides.length;
      slides.forEach((slide, i) => {
        const isCurrent = i === active;
        slide.setAttribute("data-active", isCurrent ? "true" : "false");
        slide.setAttribute("aria-hidden", isCurrent ? "false" : "true");
      });
      dots.forEach((dot, i) => {
        dot.setAttribute("aria-pressed", i === active ? "true" : "false");
      });
    };

    const schedule = () => {
      window.clearTimeout(timer);
      if (paused || reducedMotion.matches) return;
      timer = window.setTimeout(() => {
        setSlide(active + 1);
        schedule();
      }, 6500);
    };

    dots.forEach((dot, index) => {
      dot.addEventListener("click", () => {
        setSlide(index);
        schedule();
      });
    });

    carousel.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "mouse") {
        paused = true;
        window.clearTimeout(timer);
      }
    });
    carousel.addEventListener("pointerleave", () => {
      paused = false;
      schedule();
    });

    schedule();
  });

  // 2. Search Dialog + Shopify Predictive Search
  const searchOpenBtn = document.querySelector("[data-search-open]");
  const searchDialog = document.querySelector("[data-search-dialog]");
  if (searchOpenBtn && searchDialog) {
    const closeBtn = searchDialog.querySelector("[data-search-close]");
    const input = searchDialog.querySelector("input[type='search']");
    const resultsList = searchDialog.querySelector("[data-search-results]");
    const emptyNotice = searchDialog.querySelector("[data-search-empty]");
    const submitBtn = searchDialog.querySelector("button[type='submit']");

    searchOpenBtn.addEventListener("click", () => {
      searchDialog.showModal();
      input?.focus();
    });
    closeBtn?.addEventListener("click", () => searchDialog.close());

    let fetchController = null;
    input?.addEventListener("input", async () => {
      const term = input.value.trim();
      if (submitBtn) submitBtn.disabled = !term;
      if (!term) {
        if (resultsList) resultsList.innerHTML = "";
        if (emptyNotice) emptyNotice.hidden = true;
        return;
      }
      if (fetchController) fetchController.abort();
      fetchController = new AbortController();
      try {
        const res = await fetch(
          `/search/suggest.json?q=${encodeURIComponent(term)}&resources[type]=product&resources[limit]=6`,
          { signal: fetchController.signal },
        );
        if (!res.ok) return;
        const data = await res.json();
        const products = data?.resources?.results?.products ?? [];
        if (resultsList) {
          resultsList.innerHTML = products
            .map(
              (p) =>
                `<li><a href="${p.url}">${p.title.replace(/</g, "&lt;")}</a></li>`,
            )
            .join("");
        }
        if (emptyNotice) emptyNotice.hidden = products.length > 0;
      } catch {
        // Ignore aborted requests
      }
    });
  }

  // 3. Shopify Cart AJAX (+ -> - qty + stepper & header badge sync)
  const updateHeaderBadge = (count) => {
    const badge = document.querySelector(".cart-link span");
    const link = document.querySelector(".cart-link");
    if (badge) badge.textContent = String(count);
    if (link) link.setAttribute("aria-label", `Cart ${count}`);
  };

  const syncCardSteppers = (cart) => {
    const qtyByVariant = {};
    (cart?.items || []).forEach((item) => {
      qtyByVariant[String(item.variant_id)] =
        (qtyByVariant[String(item.variant_id)] || 0) + item.quantity;
    });

    document.querySelectorAll("[data-card-cart]").forEach((wrapper) => {
      const variantId = wrapper.getAttribute("data-variant-id");
      const name = wrapper.getAttribute("data-product-name") || "product";
      const available = wrapper.getAttribute("data-available") !== "false";
      const qty = qtyByVariant[variantId] || 0;

      if (qty > 0) {
        wrapper.innerHTML = `
          <div class="card-stepper" role="group" aria-label="${name} quantity">
            <button type="button" data-qty-delta="-1" aria-label="Remove one ${name}">−</button>
            <span aria-live="polite">${qty}</span>
            <button type="button" data-qty-delta="1" aria-label="Add one more ${name}">+</button>
          </div>
        `;
      } else {
        wrapper.innerHTML = `
          <button
            type="button"
            class="add"
            data-qty-delta="1"
            aria-label="Add ${name} to cart"
            ${available ? "" : "disabled"}
          >+</button>
        `;
      }
    });
  };

  const refreshCart = async () => {
    try {
      const res = await fetch("/cart.js");
      if (!res.ok) return;
      const cart = await res.json();
      updateHeaderBadge(cart.item_count || 0);
      syncCardSteppers(cart);
    } catch {
      // Ignore network errors
    }
  };

  document.addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-card-cart] [data-qty-delta]");
    if (!btn) return;
    event.preventDefault();
    const wrapper = btn.closest("[data-card-cart]");
    const variantId = Number(wrapper?.getAttribute("data-variant-id"));
    const delta = Number(btn.getAttribute("data-qty-delta"));
    if (!variantId || !delta) return;

    btn.disabled = true;
    try {
      const cartRes = await fetch("/cart.js");
      const cart = await cartRes.json();
      const existing = (cart.items || []).find((i) => i.variant_id === variantId);
      const currentQty = existing ? existing.quantity : 0;
      const nextQty = Math.max(0, currentQty + delta);

      if (currentQty === 0 && delta > 0) {
        await fetch("/cart/add.js", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: variantId, quantity: delta }),
        });
      } else {
        await fetch("/cart/change.js", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: String(variantId), quantity: nextQty }),
        });
      }
      await refreshCart();
    } finally {
      btn.disabled = false;
    }
  });

  if (document.querySelector("[data-card-cart]")) {
    refreshCart();
  }

  // 4. Sample product preview steppers & preview cart (shown only when Shopify has 0 products)
  const sampleKey = "krak-shopify-sample-cart";
  const sampleCatalogue = {
    "original-murukku": {
      name: "Original Murukku",
      size: "200 g",
      price: 249,
      thumbType: "img",
    },
    "peri-peri-murukku": {
      name: "Peri Peri Murukku",
      size: "200 g",
      price: 249,
      pos: "36.54% 47.62%",
    },
    nimki: {
      name: "Nimki",
      size: "200 g",
      price: 199,
      pos: "63.56% 47.62%",
    },
    "chocolate-brownie": {
      name: "Chocolate Brownie",
      size: "4 pcs",
      price: 299,
      pos: "90.89% 47.62%",
    },
  };
  const readSampleCart = () => {
    try {
      return JSON.parse(localStorage.getItem(sampleKey) || "{}") || {};
    } catch {
      return {};
    }
  };
  const renderSampleCartPage = (sampleCart) => {
    const container = document.querySelector("[data-sample-cart-page]");
    if (!container) return;
    const murukkuImg = container.getAttribute("data-murukku-img") || "";
    const refImg = container.getAttribute("data-ref-img") || "";
    const shopUrl = container.getAttribute("data-shop-url") || "/collections/all";

    const entries = Object.entries(sampleCart)
      .filter(([slug, qty]) => sampleCatalogue[slug] && Number(qty) > 0)
      .map(([slug, qty]) => ({ slug, qty: Number(qty), ...sampleCatalogue[slug] }));

    if (!entries.length) {
      container.innerHTML = `
        <div class="empty">
          <p>Your cart is empty.</p>
          <a class="button primary" href="${shopUrl}">Shop Snacks</a>
        </div>
      `;
      return;
    }

    let total = 0;
    const itemsHtml = entries
      .map((item) => {
        const lineTotal = item.price * item.qty;
        total += lineTotal;
        const thumbHtml =
          item.thumbType === "img"
            ? `<img src="${murukkuImg}" alt="${item.name}" class="product-art" width="120" height="120">`
            : `<div role="img" aria-label="${item.name}" class="artwork product-art" style="aspect-ratio: 2.3125; background-image: url('${refImg}'); background-size: 540.09% 1366.67%; background-position: ${item.pos};"></div>`;

        return `
          <li>
            <a href="${shopUrl}" class="cart-thumb" aria-label="${item.name}">
              ${thumbHtml}
            </a>
            <div class="cart-item-info">
              <a href="${shopUrl}"><strong>${item.name}</strong></a>
              <small>${item.size} · ₹${item.price}</small>
            </div>
            <div class="stepper" data-sample-cart="${item.slug}" data-product-name="${item.name}">
              <button type="button" data-sample-delta="-1" aria-label="Decrease ${item.name} quantity">−</button>
              <span>${item.qty}</span>
              <button type="button" data-sample-delta="1" aria-label="Increase ${item.name} quantity">+</button>
            </div>
            <strong class="cart-line-total">₹${lineTotal}</strong>
          </li>
        `;
      })
      .join("");

    container.innerHTML = `
      <ul class="cart-items">${itemsHtml}</ul>
      <p class="subtotal">
        <strong>Subtotal</strong>
        <strong>₹${total}</strong>
      </p>
      <p><small>Preview cart — add real products in Shopify Admin to enable live Shopify checkout.</small></p>
      <a class="button primary" href="${shopUrl}">Continue Shopping</a>
    `;
  };
  const renderSampleSteppers = () => {
    const sampleCart = readSampleCart();
    let totalCount = 0;
    Object.entries(sampleCart).forEach(([slug, qty]) => {
      if (sampleCatalogue[slug] && Number(qty) > 0) totalCount += Number(qty);
    });
    if (!document.querySelector("[data-card-cart]")) {
      updateHeaderBadge(totalCount);
    }

    document.querySelectorAll("[data-sample-cart]").forEach((wrapper) => {
      if (wrapper.closest("[data-sample-cart-page]")) return;
      const slug = wrapper.getAttribute("data-sample-cart");
      const name = wrapper.getAttribute("data-product-name") || "snack";
      const qty = Math.max(0, Number(sampleCart[slug] || 0));
      if (qty > 0) {
        wrapper.innerHTML = `
          <div class="card-stepper" role="group" aria-label="${name} quantity">
            <button type="button" data-sample-delta="-1" aria-label="Remove one ${name}">−</button>
            <span aria-live="polite">${qty}</span>
            <button type="button" data-sample-delta="1" aria-label="Add one more ${name}">+</button>
          </div>
        `;
      } else {
        wrapper.innerHTML = `
          <button type="button" class="add" data-sample-delta="1" aria-label="Add ${name} to cart">+</button>
        `;
      }
    });
    renderSampleCartPage(sampleCart);
  };
  document.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-sample-cart] [data-sample-delta]");
    if (!btn) return;
    event.preventDefault();
    const wrapper = btn.closest("[data-sample-cart]");
    const slug = wrapper?.getAttribute("data-sample-cart");
    const delta = Number(btn.getAttribute("data-sample-delta"));
    if (!slug || !delta) return;
    const cart = readSampleCart();
    const next = Math.max(0, (cart[slug] || 0) + delta);
    if (next > 0) cart[slug] = next;
    else delete cart[slug];
    localStorage.setItem(sampleKey, JSON.stringify(cart));
    renderSampleSteppers();
  });
  if (
    document.querySelector("[data-sample-cart]") ||
    document.querySelector("[data-sample-cart-page]")
  ) {
    renderSampleSteppers();
  }
})();
