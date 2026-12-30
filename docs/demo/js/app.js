(function () {
  "use strict";

  const Data = window.BookReserveData;

  const IS_LOCAL_ENVIRONMENT = true;
  const STATE_KEY = "bookreserve.demo.local.state.v2";
  const SESSION_KEY = "bookreserve.demo.local.session.v2";
  const NOTIFICATION_KEY = "bookreserve.demo.notifications.v1";
  const PENDING_VERIFICATION_EMAIL_KEY =
    "bookreserve.demo.pending-verification-email.v1";

  const RESERVATION_DURATION = 5 * 60 * 1000;
  const LOAN_DURATION = 7 * 60 * 1000;
  const REMINDER_THRESHOLD = 2 * 60 * 1000;

  const page = document.body.dataset.page;

  function readJson(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  function loadState() {
    const state = readJson(STATE_KEY);

    if (
      state &&
      Array.isArray(state.books) &&
      Array.isArray(state.users) &&
      Array.isArray(state.transactions)
    ) {
      return state;
    }

    const initialState = Data.createInitialState();
    saveState(initialState);

    return initialState;
  }

  function saveState(state) {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  }

  function getSession() {
    try {
      return JSON.parse(sessionStorage.getItem(SESSION_KEY));
    } catch {
      return null;
    }
  }

  function saveSession(user, token) {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        userId: user.id,
        name: user.name,
        email: user.email,
        token
      })
    );
  }

  function removeSession() {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  }

  function demoLink(kind) {
    document.getElementById("simulated-email")?.remove();
    const key = "bookreserve.demo." + kind;
    const item = readJson(key);
    if (!item || item.until <= Date.now()) return false;
    const link = document.createElement("a");
    link.id = "simulated-email";
    link.className = "button button-primary button-full";
    link.textContent = kind === "verify" ? "Confirmer mon email (simulation)" : "Réinitialiser mon mot de passe (simulation)";
    link.href = (kind === "verify" ? "verification" : "reinitialiser-mot-de-passe") + ".html?token=" + item.token;
    document.querySelector(".auth-status").after(link);
    return true;
  }

  async function demoAccount(path, data) {
    const key = "bookreserve.demo.accounts";
    const users = readJson(key) || [];
    let user = users.find(u => u.email === data.email);
    const save = () => localStorage.setItem(key, JSON.stringify(users));
    async function digest(salt) {
      const bytes = new TextEncoder().encode(data.password);
      const secret = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:new TextEncoder().encode(salt),iterations:600000},secret,256);
      return btoa(String.fromCharCode(...new Uint8Array(bits)));
    }
    if (path === "/login") {
      if (!user || await digest(user.id) !== user.hash) throw new Error("Identifiants de démonstration incorrects.");
      if (!user.verified) throw new Error("Confirmez votre adresse sur la page de vérification.");
      return {user,token:"demo"};
    }
    if (path === "/register") {
      if (user) throw new Error("Ce compte existe déjà dans ce navigateur.");
      const id = crypto.randomUUID();
      user = {id,name:data.name,email:data.email,hash:await digest(id),verified:false};
      users.push(user);
      save();
    }
    const reset = path.includes("password");
    const kind = reset ? "reset" : "verify";
    const ticket = "bookreserve.demo." + kind;
    if (data.token) {
      const item = readJson(ticket);
      if (!item || item.token !== data.token || item.until <= Date.now()) throw new Error("Lien invalide ou expiré.");
      user = users.find(u => u.id === item.id);
      if (!user) throw new Error("Compte introuvable.");
      if (reset) user.hash = await digest(user.id);
      else user.verified = true;
      save();
      localStorage.removeItem(ticket);
      return {message:reset ? "Mot de passe modifié." : "Adresse confirmée. Vous pouvez vous connecter."};
    }
    if (!user) throw new Error("Créez d’abord un compte fictif dans ce navigateur.");
    localStorage.setItem(ticket,JSON.stringify({id:user.id,token:crypto.randomUUID(),until:Date.now()+(reset?30:1440)*60000}));
    if (path === "/resend-verification") demoLink(kind);
    return {user,emailSent:true,message:"Email simulé. Utilisez le lien ci-dessous."};
  }

  async function apiRequest(path, options = {}) {
    const data = JSON.parse(options.body || "{}");
    if (data.email || data.token || path === "/login") return demoAccount(path, data);
    const session = requireSession();
    const state = loadState();
    refreshDeadlines(state, session);
    const [,kind,id,action] = path.split("/");
    if (action === "borrow") {
      const original = {...getTransaction(state,id)};
      convertReservation(state,session,id);
      state.transactions.push({...original,id:createId("history"),status:"converted",completedAt:new Date().toISOString()});
    } else if (action === "cancel") cancelReservation(state,session,id);
    else if (action === "return") returnLoan(state,session,id);
    else if (path === "/reservations") reserveBook(state,session.userId,data.bookId);
    else if (path === "/loans") borrowBook(state,session.userId,data.bookId);
    else throw new Error("Action inconnue.");
    saveState(state);
  }

  async function syncRemoteState(state, session) {
    Object.assign(state,loadState());
    state.books.sort((a,b)=>a.title.localeCompare(b.title));
    refreshDeadlines(state,session);
  }

  function requireSession() {
    const session = getSession();

    if (!session) {
      window.location.replace("index.html");
      return null;
    }

    return session;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function createId(prefix) {
    return (
      `${prefix}-${Date.now()}-` +
      Math.random().toString(36).slice(2, 9)
    );
  }

  function emailIsValid(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function showToast(message, type = "success") {
    const region = document.getElementById("toast-region");

    if (!region) {
      return;
    }

    const toast = document.createElement("div");
    toast.className = type === "error" ? "toast is-error" : "toast";

    const symbol = document.createElement("span");
    symbol.className = "toast-symbol";
    symbol.setAttribute("aria-hidden", "true");
    symbol.textContent = type === "error" ? "!" : "✓";

    const text = document.createElement("span");
    text.textContent = message;

    toast.append(symbol, text);
    region.append(toast);

    setTimeout(function () {
      toast.classList.add("is-visible");
    }, 10);

    setTimeout(function () {
      toast.classList.remove("is-visible");

      setTimeout(function () {
        toast.remove();
      }, 200);
    }, 4000);
  }

  function requestNotificationPermission() {
    if (
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(function () {
        return null;
      });
    }
  }

  function showBrowserNotification(title, message) {
    if (
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      new Notification(title, {
        body: message
      });
    }
  }

  function loadNotifications() {
    const notifications = readJson(NOTIFICATION_KEY);

    return Array.isArray(notifications) ? notifications : [];
  }

  function saveNotifications(notifications) {
    localStorage.setItem(
      NOTIFICATION_KEY,
      JSON.stringify(notifications.slice(0, 60))
    );
  }

  function notificationContent(event) {
    if (event.type === "reminder") {
      return {
        title: "Rappel d’échéance",
        message: `Il reste 2 minutes pour « ${event.bookTitle} ».`,
        tone: "reminder"
      };
    }

    if (event.type === "reservation-expired") {
      return {
        title: "Réservation expirée",
        message: `La réservation de « ${event.bookTitle} » a expiré.`,
        tone: "error"
      };
    }

    return {
      title: "Emprunt arrivé à échéance",
      message: `Le délai de l’emprunt « ${event.bookTitle} » est terminé.`,
      tone: "error"
    };
  }

  function formatNotificationDate(value) {
    return new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date(value));
  }

  function renderNotificationCenter(session) {
    const badge = document.getElementById("notification-count");
    const list = document.getElementById("notification-list");

    if (!badge || !list) {
      return;
    }

    const notifications = loadNotifications()
      .filter(function (notification) {
        return notification.userId === session.userId;
      });

    const unreadCount = notifications.filter(function (notification) {
      return !notification.read;
    }).length;

    badge.textContent = unreadCount > 9 ? "9+" : String(unreadCount);
    badge.hidden = unreadCount === 0;

    if (notifications.length === 0) {
      list.innerHTML = `
        <div class="notification-empty">
          <span aria-hidden="true">✓</span>
          <strong>Tout est à jour</strong>
          <p>Les rappels et fins de délai apparaîtront ici.</p>
        </div>
      `;

      return;
    }

    list.innerHTML = notifications
      .map(function (notification) {
        const icon = notification.tone === "error" ? "!" : "◷";

        return `
          <article
            class="notification-item ${notification.read ? "" : "is-unread"}"
          >
            <span
              class="notification-item-icon is-${notification.tone}"
              aria-hidden="true"
            >
              ${icon}
            </span>
            <div>
              <strong>${escapeHtml(notification.title)}</strong>
              <p>${escapeHtml(notification.message)}</p>
              <time datetime="${escapeHtml(notification.createdAt)}">
                ${escapeHtml(formatNotificationDate(notification.createdAt))}
              </time>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function addDeadlineNotification(session, event, content) {
    const notifications = loadNotifications();

    notifications.unshift({
      id: createId("notification"),
      userId: session.userId,
      type: event.type,
      tone: content.tone,
      title: content.title,
      message: content.message,
      createdAt: new Date().toISOString(),
      read: false
    });

    saveNotifications(notifications);
    renderNotificationCenter(session);
  }

  function markNotificationsRead(session) {
    const notifications = loadNotifications();

    notifications.forEach(function (notification) {
      if (notification.userId === session.userId) {
        notification.read = true;
      }
    });

    saveNotifications(notifications);
    renderNotificationCenter(session);
  }

  function bindNotificationCenter(session) {
    const toggle = document.getElementById("notification-toggle");
    const panel = document.getElementById("notification-panel");

    if (!toggle || !panel) {
      return;
    }

    renderNotificationCenter(session);

    toggle.addEventListener("click", function (event) {
      event.stopPropagation();
      const opening = panel.hidden;

      panel.hidden = !opening;
      toggle.setAttribute("aria-expanded", String(opening));

      if (opening) {
        markNotificationsRead(session);
      }
    });

    panel.addEventListener("click", function (event) {
      event.stopPropagation();
    });

    const markRead = panel.querySelector(
      "[data-mark-notifications-read]"
    );

    markRead.addEventListener("click", function () {
      markNotificationsRead(session);
    });

    document.addEventListener("click", function () {
      panel.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
    });
  }

  function setFormError(form, fieldName, message) {
    const error = form.querySelector(
      `[data-error-for="${fieldName}"]`
    );

    const input = form.elements[fieldName];

    if (error) {
      error.textContent = message;
    }

    if (input) {
      input.setAttribute(
        "aria-invalid",
        message ? "true" : "false"
      );
    }
  }

  function clearFormErrors(form) {
    form.querySelectorAll(".field-error").forEach(function (error) {
      error.textContent = "";
    });

    form.querySelectorAll("[aria-invalid]").forEach(function (input) {
      input.removeAttribute("aria-invalid");
    });
  }

  function bindPasswordToggles() {
    document
      .querySelectorAll("[data-toggle-password]")
      .forEach(function (button) {
        button.addEventListener("click", function () {
          const input = document.getElementById(
            button.dataset.togglePassword
          );

          const visible = input.type === "password";

          input.type = visible ? "text" : "password";
          button.textContent = visible ? "Masquer" : "Afficher";
        });
      });
  }

  function userInitials(name) {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map(function (part) {
        return part.charAt(0);
      })
      .join("")
      .toUpperCase();
  }

  function bindEnvironmentLabels() {
    const version = IS_LOCAL_ENVIRONMENT
      ? "Démo locale"
      : "Version cloud";

    document
      .querySelectorAll("[data-environment-status]")
      .forEach(function (label) {
        label.textContent = `${version} active`;
      });

    document
      .querySelectorAll("[data-environment-label]")
      .forEach(function (label) {
        label.textContent = `${version} · Interface utilisateur`;
      });
  }

  function bindUserInterface(session, state) {
    const name = document.getElementById("user-name");
    const avatar = document.getElementById("user-avatar");

    if (name) {
      name.textContent = session.name;
    }

    if (avatar) {
      avatar.textContent = userInitials(session.name);
    }

    document.querySelectorAll("[data-logout]").forEach(function (button) {
      button.addEventListener("click", function () {
        removeSession();
        window.location.assign("index.html");
      });
    });

    updateNavigationCount(session, state);
    bindEnvironmentLabels();
    bindNotificationCenter(session);
  }

  function updateNavigationCount(session, state) {
    const count = state.transactions.filter(function (transaction) {
      return (
        transaction.userId === session.userId &&
        (
          transaction.status === "reserved" ||
          transaction.status === "borrowed"
        )
      );
    }).length;

    const badge = document.getElementById("navigation-count");

    if (badge) {
      badge.textContent = String(count);
    }
  }

  function getBook(state, bookId) {
    return state.books.find(function (book) {
      return book.id === bookId;
    });
  }

  function getTransaction(state, transactionId) {
    return state.transactions.find(function (transaction) {
      return transaction.id === transactionId;
    });
  }

  function hasActiveTransaction(state, userId, bookId) {
    return state.transactions.some(function (transaction) {
      return (
        transaction.userId === userId &&
        transaction.bookId === bookId &&
        (
          transaction.status === "reserved" ||
          transaction.status === "borrowed"
        )
      );
    });
  }

  function releaseCopy(state, bookId) {
    const book = getBook(state, bookId);

    if (book) {
      book.availableCopies = Math.min(
        book.totalCopies,
        book.availableCopies + 1
      );
    }
  }

  function processDeadlines(state, session) {
    const now = Date.now();
    const events = [];
    let changed = false;

    state.transactions.forEach(function (transaction) {
      const active =
        transaction.status === "reserved" ||
        transaction.status === "borrowed";

      if (!active) {
        return;
      }

      const book = getBook(state, transaction.bookId);
      const dueTime = new Date(transaction.dueAt).getTime();
      const remaining = dueTime - now;

      if (
        remaining > 0 &&
        remaining <= REMINDER_THRESHOLD &&
        !transaction.reminderSentAt
      ) {
        transaction.reminderSentAt = new Date(now).toISOString();
        transaction.reminderEmailStatus = "pending-backend";
        changed = true;

        if (transaction.userId === session.userId) {
          events.push({
            type: "reminder",
            bookTitle: book.title
          });
        }
      }

      if (remaining <= 0 && !transaction.expirationNotifiedAt) {
        transaction.expirationNotifiedAt =
          new Date(now).toISOString();

        transaction.expirationEmailStatus = "pending-backend";
        changed = true;

        if (transaction.status === "reserved") {
          transaction.status = "expired";
          transaction.completedAt = new Date(now).toISOString();

          releaseCopy(state, transaction.bookId);

          if (transaction.userId === session.userId) {
            events.push({
              type: "reservation-expired",
              bookTitle: book.title
            });
          }
        } else if (transaction.userId === session.userId) {
          events.push({
            type: "loan-overdue",
            bookTitle: book.title
          });
        }
      }
    });

    return {
      changed,
      events
    };
  }

  function showDeadlineEvents(events, session) {
    events.forEach(function (event) {
      const content = notificationContent(event);

      addDeadlineNotification(session, event, content);
      showToast(
        content.message,
        content.tone === "error" ? "error" : "success"
      );

    });
  }

  function refreshDeadlines(state, session) {
    Object.assign(state, loadState());
    const result = processDeadlines(state, session);
    state.reservationHistory = state.transactions
      .filter(t => t.userId === session.userId && ["cancelled","converted","expired"].includes(t.status))
      .map(t => ({...t,book:getBook(state,t.bookId),endedAt:t.completedAt}))
      .sort((a,b)=>b.endedAt.localeCompare(a.endedAt));

    if (result.changed) {
      saveState(state);
    }

    showDeadlineEvents(result.events, session);
    return result;
  }

  function reserveBook(state, userId, bookId) {
    const book = getBook(state, bookId);

    if (!book) {
      throw new Error("Livre introuvable.");
    }

    if (hasActiveTransaction(state, userId, bookId)) {
      throw new Error("Ce livre figure déjà dans Mes livres.");
    }

    if (book.availableCopies <= 0) {
      throw new Error("Aucun exemplaire n’est disponible.");
    }

    const now = Date.now();

    book.availableCopies -= 1;

    state.transactions.push({
      id: createId("reservation"),
      userId,
      bookId,
      status: "reserved",
      startedAt: new Date(now).toISOString(),
      dueAt: new Date(
        now + RESERVATION_DURATION
      ).toISOString()
    });
  }

  function borrowBook(state, userId, bookId) {
    const book = getBook(state, bookId);

    if (!book) {
      throw new Error("Livre introuvable.");
    }

    if (hasActiveTransaction(state, userId, bookId)) {
      throw new Error("Ce livre figure déjà dans Mes livres.");
    }

    if (book.availableCopies <= 0) {
      throw new Error("Aucun exemplaire n’est disponible.");
    }

    const now = Date.now();

    book.availableCopies -= 1;

    state.transactions.push({
      id: createId("loan"),
      userId,
      bookId,
      status: "borrowed",
      startedAt: new Date(now).toISOString(),
      dueAt: new Date(now + LOAN_DURATION).toISOString()
    });
  }

  function convertReservation(state, session, transactionId) {
    const transaction = getTransaction(state, transactionId);

    if (
      !transaction ||
      transaction.userId !== session.userId ||
      transaction.status !== "reserved"
    ) {
      throw new Error("Cette réservation n’est plus disponible.");
    }

    const now = Date.now();

    transaction.status = "borrowed";
    transaction.startedAt = new Date(now).toISOString();
    transaction.dueAt = new Date(
      now + LOAN_DURATION
    ).toISOString();

    delete transaction.reminderSentAt;
    delete transaction.expirationNotifiedAt;
    delete transaction.reminderEmailStatus;
    delete transaction.expirationEmailStatus;
  }

  function cancelReservation(state, session, transactionId) {
    const transaction = getTransaction(state, transactionId);

    if (
      !transaction ||
      transaction.userId !== session.userId ||
      transaction.status !== "reserved"
    ) {
      throw new Error("Cette réservation ne peut pas être annulée.");
    }

    transaction.status = "cancelled";
    transaction.completedAt = new Date().toISOString();

    releaseCopy(state, transaction.bookId);
  }

  function returnLoan(state, session, transactionId) {
    const transaction = getTransaction(state, transactionId);

    if (
      !transaction ||
      transaction.userId !== session.userId ||
      transaction.status !== "borrowed"
    ) {
      throw new Error("Cet emprunt ne peut pas être retourné.");
    }

    transaction.status = "returned";
    transaction.completedAt = new Date().toISOString();

    releaseCopy(state, transaction.bookId);
  }

  function activeUserTransactions(state, userId) {
    return state.transactions
      .filter(function (transaction) {
        return (
          transaction.userId === userId &&
          (
            transaction.status === "reserved" ||
            transaction.status === "borrowed"
          )
        );
      })
      .map(function (transaction) {
        return {
          ...transaction,
          book: getBook(state, transaction.bookId)
        };
      });
  }

  function formatDate(value) {
    return new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(value));
  }

  function remainingTime(value) {
    const difference = new Date(value).getTime() - Date.now();
    const safeDifference = Math.max(0, difference);

    return {
      expired: difference <= 0,
      minutes: Math.floor(safeDifference / 60000),
      seconds: Math.floor((safeDifference % 60000) / 1000)
    };
  }

  function remainingLabel(value) {
    const remaining = remainingTime(value);

    if (remaining.expired) {
      return "Délai terminé";
    }

    return (
      `${remaining.minutes} min ` +
      `${remaining.seconds} s restantes`
    );
  }

  function compactRemainingLabel(value) {
    const remaining = remainingTime(value);

    if (remaining.expired) {
      return "Terminé";
    }

    return (
      `${remaining.minutes}:` +
      String(remaining.seconds).padStart(2, "0")
    );
  }

  function renderHeaderDeadlines(state, session) {
    const container = document.getElementById("header-deadlines");

    if (!container) {
      return;
    }

    const transactions = activeUserTransactions(
      state,
      session.userId
    ).sort(function (left, right) {
      return (
        new Date(left.dueAt).getTime() -
        new Date(right.dueAt).getTime()
      );
    });

    container.classList.toggle(
      "is-empty",
      transactions.length === 0
    );

    if (transactions.length === 0) {
      container.innerHTML = `
        <span class="header-deadlines-empty">Aucune échéance</span>
      `;

      return;
    }

    container.innerHTML = transactions
      .map(function (transaction) {
        const reservation = transaction.status === "reserved";
        const title = transaction.book?.title || "Ouvrage";

        return `
          <div
            class="header-deadline-chip"
            title="${escapeHtml(title)}"
          >
            <span class="header-deadline-kind">
              ${reservation ? "Réservation" : "Emprunt"}
            </span>
            <strong>${escapeHtml(title)}</strong>
            <time datetime="${escapeHtml(transaction.dueAt)}">
              ${escapeHtml(compactRemainingLabel(transaction.dueAt))}
            </time>
          </div>
        `;
      })
      .join("");
  }

  function progressPercentage(transaction) {
    const start = new Date(transaction.startedAt).getTime();
    const end = new Date(transaction.dueAt).getTime();
    const total = end - start;
    const remaining = end - Date.now();

    if (total <= 0) {
      return 0;
    }

    return Math.max(
      0,
      Math.min(100, (remaining / total) * 100)
    );
  }

  function replaceBrokenCovers(container) {
    container
      .querySelectorAll("img[data-book-cover]")
      .forEach(function (image) {
        image.addEventListener(
          "error",
          function () {
            const fallback = document.createElement("div");
            const title = document.createElement("strong");

            fallback.className = "cover-fallback";
            title.textContent = image.dataset.bookTitle;

            fallback.append(title);
            image.replaceWith(fallback);
          },
          { once: true }
        );
      });
  }

  function initLoginPage() {
    bindPasswordToggles();

    if (getSession()) {
      window.location.replace("catalogue.html");
      return;
    }

    const form = document.getElementById("login-form");

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearFormErrors(form);

      const email = form.elements.email.value
        .trim()
        .toLowerCase();

      const password = form.elements.password.value;
      let valid = true;

      if (!emailIsValid(email)) {
        setFormError(
          form,
          "email",
          "Saisissez une adresse email valide."
        );

        valid = false;
      }

      if (password.length < 8) {
        setFormError(
          form,
          "password",
          "Utilisez au moins 8 caractères."
        );

        valid = false;
      }

      if (!valid) {
        return;
      }

      const submitButton = form.querySelector(
        'button[type="submit"]'
      );

      submitButton.disabled = true;

      try {
        const result = await apiRequest("/login", {
          method: "POST",
          body: JSON.stringify({ email, password })
        });


        saveSession(result.user, result.token);

        window.location.assign("catalogue.html");
      } catch (error) {
        setFormError(
          form,
          "email",
          error.message
        );
      } finally {
        submitButton.disabled = false;
      }
    });
  }

  function initRegisterPage() {
    bindPasswordToggles();

    const form = document.getElementById("register-form");

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearFormErrors(form);

      const name = form.elements.name.value
        .trim()
        .replace(/\s+/g, " ");

      const email = form.elements.email.value
        .trim()
        .toLowerCase();

      const password = form.elements.password.value;
      const confirmation = form.elements.confirm.value;

      let valid = true;

      if (name.length < 2) {
        setFormError(
          form,
          "name",
          "Saisissez votre nom complet."
        );

        valid = false;
      }

      if (!emailIsValid(email)) {
        setFormError(
          form,
          "email",
          "Saisissez une adresse email valide."
        );

        valid = false;
      }

      if (password.length < 8) {
        setFormError(
          form,
          "password",
          "Utilisez au moins 8 caractères."
        );

        valid = false;
      }

      if (password !== confirmation) {
        setFormError(
          form,
          "confirm",
          "Les mots de passe ne correspondent pas."
        );

        valid = false;
      }

      if (!valid) {
        return;
      }

      const submitButton = form.querySelector(
        'button[type="submit"]'
      );

      submitButton.disabled = true;

      try {
        const result = await apiRequest("/register", {
          method: "POST",
          body: JSON.stringify({
            name,
            email,
            password,
            passwordConfirmation: confirmation
          })
        });

        sessionStorage.setItem(
          PENDING_VERIFICATION_EMAIL_KEY,
          result.user.email
        );

        const sent = result.emailSent ? "1" : "0";
        window.location.assign(
          `verification.html?sent=${sent}`
        );
      } catch (error) {
        const fields = error.fields || {};

        Object.entries(fields).forEach(function ([field, message]) {
          setFormError(
            form,
            field === "confirmation" ? "confirm" : field,
            message
          );
        });

        if (Object.keys(fields).length === 0) {
          setFormError(
            form,
            error.status === 409 ? "email" : "name",
            error.message
          );
        }
      } finally {
        submitButton.disabled = false;
      }
    });
  }

  function setAuthStatus(element, message, type = "success") {
    element.textContent = message;
    element.classList.toggle("is-error", type === "error");
    element.hidden = false;
  }

  function initVerificationPage() {
    const parameters = new URLSearchParams(window.location.search);
    const token = parameters.get("token") || "";
    const sent = parameters.get("sent");
    const status = document.getElementById("verification-status");
    const form = document.getElementById(
      "resend-verification-form"
    );
    const loginLink = document.getElementById(
      "verification-login-link"
    );

    const pendingEmail = sessionStorage.getItem(
      PENDING_VERIFICATION_EMAIL_KEY
    );

    if (pendingEmail) {
      form.elements.email.value = pendingEmail;
    }

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearFormErrors(form);

      const email = form.elements.email.value
        .trim()
        .toLowerCase();

      if (!emailIsValid(email)) {
        setFormError(
          form,
          "email",
          "Saisissez une adresse email valide."
        );
        return;
      }

      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;

      try {
        const result = await apiRequest("/resend-verification", {
          method: "POST",
          body: JSON.stringify({ email })
        });

        setAuthStatus(status, result.message);
      } catch (error) {
        setAuthStatus(status, error.message, "error");
      } finally {
        button.disabled = false;
      }
    });

    if (token) {
      form.hidden = true;
      setAuthStatus(
        status,
        "Vérification de votre adresse email…"
      );

      apiRequest("/verify-email", {
        method: "POST",
        body: JSON.stringify({ token })
      })
        .then(function (result) {
          sessionStorage.removeItem(
            PENDING_VERIFICATION_EMAIL_KEY
          );
          setAuthStatus(status, result.message);
          loginLink.hidden = false;
        })
        .catch(function (error) {
          setAuthStatus(status, error.message, "error");
          form.hidden = false;
        });

      return;
    }

    if (demoLink("verify")) {
      setAuthStatus(status,"Ouvrez le lien de confirmation simulé ci-dessous.");
      return;
    }
    if (sent === "0") {
      setAuthStatus(
        status,
        "Compte créé, mais l'email n'a pas pu être envoyé. " +
          "Utilisez le formulaire pour réessayer.",
        "error"
      );
      return;
    }

    setAuthStatus(
      status,
      "Compte créé. Consultez votre boîte de réception pour " +
        "confirmer votre adresse email."
    );
  }

  function initForgotPasswordPage() {
    const form = document.getElementById("forgot-password-form");
    const status = document.getElementById("forgot-password-status");

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearFormErrors(form);

      const email = form.elements.email.value
        .trim()
        .toLowerCase();

      if (!emailIsValid(email)) {
        setFormError(
          form,
          "email",
          "Saisissez une adresse email valide."
        );
        return;
      }

      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;

      try {
        const result = await apiRequest("/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email })
        });

        setAuthStatus(status, result.message);
        demoLink("reset");
        form.reset();
      } catch (error) {
        setAuthStatus(status, error.message, "error");
      } finally {
        button.disabled = false;
      }
    });
  }

  function initResetPasswordPage() {
    bindPasswordToggles();

    const form = document.getElementById("reset-password-form");
    const status = document.getElementById("reset-password-status");
    const loginLink = document.getElementById("reset-login-link");
    const token = new URLSearchParams(
      window.location.search
    ).get("token") || "";

    if (!token) {
      form.hidden = true;
      setAuthStatus(
        status,
        "Le lien de réinitialisation est invalide.",
        "error"
      );
      return;
    }

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      clearFormErrors(form);

      const password = form.elements.password.value;
      const confirmation = form.elements.confirm.value;
      let valid = true;

      if (password.length < 8) {
        setFormError(
          form,
          "password",
          "Utilisez au moins 8 caractères."
        );
        valid = false;
      }

      if (password !== confirmation) {
        setFormError(
          form,
          "confirm",
          "Les mots de passe ne correspondent pas."
        );
        valid = false;
      }

      if (!valid) {
        return;
      }

      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;

      try {
        const result = await apiRequest("/reset-password", {
          method: "POST",
          body: JSON.stringify({
            token,
            password,
            passwordConfirmation: confirmation
          })
        });

        setAuthStatus(status, result.message);
        form.hidden = true;
        loginLink.hidden = false;
      } catch (error) {
        const fields = error.fields || {};

        Object.entries(fields).forEach(function ([field, message]) {
          if (field === "token") {
            setAuthStatus(status, message, "error");
            return;
          }

          setFormError(
            form,
            field === "confirmation" ? "confirm" : field,
            message
          );
        });

        if (Object.keys(fields).length === 0) {
          setAuthStatus(status, error.message, "error");
        }
      } finally {
        button.disabled = false;
      }
    });
  }

  function stockLabel(book) {
    if (book.availableCopies <= 0) {
      return "Indisponible";
    }

    return "Disponible";
  }

  function createBookCard(book, activeTransaction) {
    const unavailable = book.availableCopies <= 0;
    const alreadyActive = Boolean(activeTransaction);
    const disabled = unavailable || alreadyActive;

    let availabilityClass = "availability";
    let availabilityText = stockLabel(book);

    if (unavailable) {
      availabilityClass += " is-unavailable";
    }

    if (alreadyActive) {
      availabilityClass += " is-owned";

      availabilityText =
        activeTransaction.status === "reserved"
          ? "Déjà réservé"
          : "Déjà emprunté";
    }

    return `
      <article class="book-card" data-book-id="${escapeHtml(book.id)}">
        <div class="cover-wrapper">
          <img
            src="${escapeHtml(book.cover)}"
            alt="Couverture de ${escapeHtml(book.title)}"
            data-book-cover
            data-book-title="${escapeHtml(book.title)}"
          >
        </div>

        <div class="book-card-content">
          <div class="book-stock-row">
            <div class="${availabilityClass}">
              ${escapeHtml(availabilityText)}
            </div>

            <span
              class="stock-count ${unavailable ? "is-empty" : ""}"
              aria-label="${escapeHtml(
                `${book.availableCopies} exemplaires disponibles sur ${book.totalCopies}`
              )}"
            >
              Stock : ${escapeHtml(book.availableCopies)}
              / ${escapeHtml(book.totalCopies)}
            </span>
          </div>

          <h3>${escapeHtml(book.title)}</h3>

          <p class="book-subtitle">
            ${escapeHtml(book.subtitle)}
          </p>

          <p class="book-author">
            ${escapeHtml(book.author)}
          </p>

          <div class="book-actions">
            <button
              class="button button-primary"
              type="button"
              data-book-action="reserve"
              ${disabled ? "disabled" : ""}
            >
              ${alreadyActive ? "Dans Mes livres" : "Réserver 5 min"}
            </button>

            <button
              class="button button-secondary"
              type="button"
              data-book-action="borrow"
              ${disabled ? "disabled" : ""}
            >
              Emprunter 7 min
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function renderWatchPanel(state, session) {
    const panel = document.getElementById("watch-panel");

    if (!panel) {
      return;
    }

    const transactions = activeUserTransactions(
      state,
      session.userId
    ).sort(function (left, right) {
      return (
        new Date(left.dueAt).getTime() -
        new Date(right.dueAt).getTime()
      );
    });

    if (transactions.length === 0) {
      panel.innerHTML = `
        <p>
          Aucune échéance active.
          Réservez ou empruntez un ouvrage pour commencer.
        </p>
      `;

      return;
    }

    panel.innerHTML = `
      <p>
        ${transactions.length === 1
          ? "Votre échéance active."
          : `Vos ${transactions.length} échéances actives.`}
      </p>

      <div class="deadline-list">
        ${transactions
          .map(function (transaction) {
            const reservation = transaction.status === "reserved";
            const progress = progressPercentage(transaction);
            const title = transaction.book?.title || "Ouvrage";

            return `
              <article class="deadline-card">
                <strong>${escapeHtml(title)}</strong>

                <span>
                  ${reservation ? "Retrait" : "Retour"}
                  avant le ${escapeHtml(formatDate(transaction.dueAt))}
                </span>

                <div
                  class="deadline-progress"
                  role="progressbar"
                  aria-label="Temps restant pour ${escapeHtml(title)}"
                  aria-valuenow="${Math.round(progress)}"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <span style="width: ${progress}%"></span>
                </div>

                <span>${escapeHtml(remainingLabel(transaction.dueAt))}</span>
              </article>
            `;
          })
          .join("")}
      </div>
    `;
  }

  async function initCataloguePage() {
    const session = requireSession();

    if (!session) {
      return;
    }

    const state = loadState();

    try {
      await syncRemoteState(state, session);
    } catch (error) {
      showToast(
        "Catalogue local utilisé : " + error.message,
        "error"
      );
    }

    bindUserInterface(session, state);

    const grid = document.getElementById("book-grid");
    const search = document.getElementById("book-search");
    const empty = document.getElementById("empty-search");
    const results = document.getElementById("results-count");
    const available = document.getElementById("available-count");

    function render() {
      const query = search.value
        .trim()
        .toLocaleLowerCase("fr");

      const books = state.books.filter(function (book) {
        return (
          book.title.toLocaleLowerCase("fr").includes(query) ||
          book.subtitle.toLocaleLowerCase("fr").includes(query) ||
          book.author.toLocaleLowerCase("fr").includes(query)
        );
      });

      const activeTransactions = activeUserTransactions(
        state,
        session.userId
      );

      grid.innerHTML = books
        .map(function (book) {
          const transaction = activeTransactions.find(
            function (item) {
              return item.bookId === book.id;
            }
          );

          return createBookCard(book, transaction);
        })
        .join("");

      grid.hidden = books.length === 0;
      empty.hidden = books.length !== 0;

      results.textContent =
        `${books.length} ` +
        (books.length === 1 ? "ouvrage" : "ouvrages");

      const totalAvailable = state.books.reduce(
        function (total, book) {
          return total + book.availableCopies;
        },
        0
      );

      available.textContent =
        `${totalAvailable} ` +
        (
          totalAvailable === 1
            ? "exemplaire disponible"
            : "exemplaires disponibles"
        );

      updateNavigationCount(session, state);
      renderHeaderDeadlines(state, session);
      renderWatchPanel(state, session);
      replaceBrokenCovers(grid);
    }

    grid.addEventListener("click", async function (event) {
      const button = event.target.closest("[data-book-action]");

      if (!button) {
        return;
      }

      const card = button.closest("[data-book-id]");
      const bookId = card.dataset.bookId;

      requestNotificationPermission();
      button.disabled = true;

      try {
        if (button.dataset.bookAction === "reserve") {
          await apiRequest("/reservations", {
            method: "POST",
            body: JSON.stringify({ bookId })
          });

          showToast("Livre réservé pendant 5 minutes.");
        } else {
          await apiRequest("/loans", {
            method: "POST",
            body: JSON.stringify({ bookId })
          });

          showToast("Emprunt enregistré pendant 7 minutes.");
        }

        await syncRemoteState(state, session);
        render();
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        button.disabled = false;
      }
    });

    search.addEventListener("input", render);

    render();
    setInterval(function () {
      const deadlineResult = refreshDeadlines(state, session);

      if (deadlineResult.changed) {
        render();
        return;
      }

      renderHeaderDeadlines(state, session);
      renderWatchPanel(state, session);
    }, 1000);

    setInterval(async function () {
      try {
        await syncRemoteState(state, session);
        render();
      } catch (error) {
        console.error(error);
      }
    }, 10000);
  }

  function createTransactionCard(transaction) {
    const reservation = transaction.status === "reserved";
    const overdue =
      transaction.status === "borrowed" &&
      remainingTime(transaction.dueAt).expired;

    const progress = progressPercentage(transaction);

    const statusText = overdue
      ? "En retard"
      : reservation
        ? "Réservé"
        : "Emprunté";

    let statusClass = "transaction-status";

    if (reservation) {
      statusClass += " is-reservation";
    }

    if (overdue) {
      statusClass += " is-overdue";
    }

    return `
      <article
        class="transaction-card"
        data-transaction-id="${escapeHtml(transaction.id)}"
        data-transaction-status="${escapeHtml(transaction.status)}"
        data-started-at="${escapeHtml(transaction.startedAt)}"
        data-due-at="${escapeHtml(transaction.dueAt)}"
      >
        <img
          class="transaction-cover"
          src="${escapeHtml(transaction.book.cover)}"
          alt="Couverture de ${escapeHtml(transaction.book.title)}"
          data-book-cover
          data-book-title="${escapeHtml(transaction.book.title)}"
        >

        <div class="transaction-content">
          <div class="transaction-heading">
            <span class="${statusClass}">
              ${statusText}
            </span>

            <span class="transaction-deadline">
              À ${reservation ? "retirer" : "retourner"}
              avant le ${escapeHtml(formatDate(transaction.dueAt))}
            </span>
          </div>

          <h3>${escapeHtml(transaction.book.title)}</h3>
          <p>${escapeHtml(transaction.book.author)}</p>

          <div
            class="time-progress ${overdue ? "is-overdue" : ""}"
            role="progressbar"
            aria-label="Temps restant"
            aria-valuenow="${Math.round(progress)}"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <span style="width: ${progress}%"></span>
          </div>

          <strong
            class="remaining-time ${overdue ? "is-overdue" : ""}"
          >
            ${escapeHtml(remainingLabel(transaction.dueAt))}
          </strong>
        </div>

        <div class="transaction-actions">
          ${
            reservation
              ? `
                <button
                  class="button button-primary"
                  type="button"
                  data-transaction-action="convert"
                >
                  Déclarer le retrait
                </button>

                <button
                  class="button button-danger"
                  type="button"
                  data-transaction-action="cancel"
                >
                  Annuler
                </button>
              `
              : `
                <button
                  class="button button-secondary"
                  type="button"
                  data-transaction-action="return"
                >
                  Déclarer le retour
                </button>
              `
          }
        </div>
      </article>
    `;
  }

  function createReservationHistoryItem(reservation) {
    const statusLabels = {
      cancelled: "Annulée",
      converted: "Convertie en emprunt",
      expired: "Expirée"
    };

    const status = statusLabels[reservation.status] || "Terminée";
    const endedAt = reservation.endedAt || reservation.expiresAt;

    return `
      <article class="reservation-history-item">
        <img
          class="reservation-history-cover"
          src="${escapeHtml(reservation.book.cover)}"
          alt="Couverture de ${escapeHtml(reservation.book.title)}"
          data-book-cover
          data-book-title="${escapeHtml(reservation.book.title)}"
        >

        <div class="reservation-history-content">
          <div class="reservation-history-heading">
            <span
              class="reservation-history-status is-${escapeHtml(
                reservation.status
              )}"
            >
              ${escapeHtml(status)}
            </span>

            <span>
              Terminée le ${escapeHtml(formatDate(endedAt))}
            </span>
          </div>

          <h3>${escapeHtml(reservation.book.title)}</h3>
          <p>${escapeHtml(reservation.book.author)}</p>
        </div>
      </article>
    `;
  }

  function updateLiveTransactionTimers(root) {
    root
      .querySelectorAll(".transaction-card[data-due-at]")
      .forEach(function (card) {
        const dueAt = card.dataset.dueAt;
        const startedAt = card.dataset.startedAt;
        const reservation =
          card.dataset.transactionStatus === "reserved";

        const expired = remainingTime(dueAt).expired;
        const overdue = !reservation && expired;

        const progress = progressPercentage({
          startedAt,
          dueAt
        });

        const status = card.querySelector(
          ".transaction-status"
        );

        const progressBar = card.querySelector(
          ".time-progress"
        );

        const progressFill = progressBar?.querySelector("span");
        const remaining = card.querySelector(".remaining-time");

        if (status) {
          status.textContent = overdue
            ? "En retard"
            : reservation
              ? "Réservé"
              : "Emprunté";

          status.classList.toggle("is-overdue", overdue);
        }

        if (progressBar) {
          progressBar.setAttribute(
            "aria-valuenow",
            String(Math.round(progress))
          );

          progressBar.classList.toggle("is-overdue", overdue);
        }

        if (progressFill) {
          progressFill.style.width = `${progress}%`;
        }

        if (remaining) {
          remaining.textContent = remainingLabel(dueAt);
          remaining.classList.toggle("is-overdue", overdue);
        }
      });
  }

  async function initMyBooksPage() {
    const session = requireSession();

    if (!session) {
      return;
    }

    const state = loadState();

    try {
      await syncRemoteState(state, session);
    } catch (error) {
      showToast(
        "Impossible de synchroniser Mes livres : " + error.message,
        "error"
      );
    }

    bindUserInterface(session, state);

    const reservationList =
      document.getElementById("reservation-list");

    const loanList =
      document.getElementById("loan-list");

    const reservationHistoryList =
      document.getElementById("reservation-history-list");

    const reservationEmpty =
      document.getElementById("reservation-empty");

    const loanEmpty =
      document.getElementById("loan-empty");

    const reservationHistoryEmpty =
      document.getElementById("reservation-history-empty");

    function render() {
      const transactions = activeUserTransactions(
        state,
        session.userId
      );

      const reservations = transactions.filter(
        function (transaction) {
          return transaction.status === "reserved";
        }
      );

      const loans = transactions.filter(
        function (transaction) {
          return transaction.status === "borrowed";
        }
      );

      const reservationHistory = Array.isArray(
        state.reservationHistory
      )
        ? state.reservationHistory
        : [];

      reservationList.innerHTML =
        reservations.map(createTransactionCard).join("");

      loanList.innerHTML =
        loans.map(createTransactionCard).join("");

      reservationHistoryList.innerHTML = reservationHistory
        .map(createReservationHistoryItem)
        .join("");

      reservationEmpty.hidden = reservations.length !== 0;
      loanEmpty.hidden = loans.length !== 0;
      reservationHistoryEmpty.hidden =
        reservationHistory.length !== 0;

      document.getElementById("reservation-count").textContent =
        String(reservations.length);

      document.getElementById("loan-count").textContent =
        String(loans.length);

      document.getElementById(
        "reservation-history-count"
      ).textContent = String(reservationHistory.length);

      updateNavigationCount(session, state);
      renderHeaderDeadlines(state, session);
      replaceBrokenCovers(reservationList);
      replaceBrokenCovers(loanList);
      replaceBrokenCovers(reservationHistoryList);
    }

    async function handleAction(event) {
      const button = event.target.closest(
        "[data-transaction-action]"
      );

      if (!button) {
        return;
      }

      const card = button.closest("[data-transaction-id]");
      const transactionId = card.dataset.transactionId;
      const action = button.dataset.transactionAction;
      button.disabled = true;

      try {
        if (action === "convert") {
          await apiRequest(
            `/reservations/${transactionId}/borrow`,
            { method: "POST" }
          );

          showToast("Réservation convertie en emprunt de 7 minutes.");
        }

        if (action === "cancel") {
          await apiRequest(
            `/reservations/${transactionId}/cancel`,
            { method: "POST" }
          );

          showToast("Réservation annulée et exemplaire libéré.");
        }

        if (action === "return") {
          await apiRequest(
            `/loans/${transactionId}/return`,
            { method: "POST" }
          );

          showToast("Retour enregistré et exemplaire libéré.");
        }

        await syncRemoteState(state, session);
        render();
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        button.disabled = false;
      }
    }

    reservationList.addEventListener("click", handleAction);
    loanList.addEventListener("click", handleAction);

    render();
    setInterval(function () {
      const deadlineResult = refreshDeadlines(state, session);

      if (deadlineResult.changed) {
        render();
        return;
      }

      renderHeaderDeadlines(state, session);
      updateLiveTransactionTimers(document);
    }, 1000);

    setInterval(async function () {
      try {
        await syncRemoteState(state, session);
        render();
      } catch (error) {
        console.error(error);
      }
    }, 10000);
  }

  if (page === "login") {
    document.getElementById("demo-entry").onclick = () => {
      saveSession({id:"guest",name:"Camille Martin",email:"demo@example.test"},"demo");
      location.assign("catalogue.html");
    };
    initLoginPage();
  }

  if (page === "register") {
    initRegisterPage();
  }

  if (page === "verify-email") {
    initVerificationPage();
  }

  if (page === "forgot-password") {
    initForgotPasswordPage();
  }

  if (page === "reset-password") {
    initResetPasswordPage();
  }

  if (page === "catalogue") {
    initCataloguePage();
  }

  if (page === "my-books") {
    initMyBooksPage();
  }
})();
