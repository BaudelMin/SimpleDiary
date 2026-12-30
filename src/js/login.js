const loginForm = document.getElementById('loginForm');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const rememberInput = document.getElementById('remember');
const submitBtn = document.getElementById('loginSubmit');
const formError = document.getElementById('formError');
const capsWarning = document.getElementById('capsWarning');

// Already signed in with "Keep me signed in"? Go straight to the journal.
if (UI.getUser()) {
    window.api.navigate('src/html/dashboard.html');
}

UI.bindThemeToggles();
UI.bindPasswordToggles();

// Prefill the last remembered username
const rememberedUsername = UI.getRememberedUsername();
if (rememberedUsername) {
    usernameInput.value = rememberedUsername;
    rememberInput.checked = true;
    passwordInput.focus();
}

const showError = (message) => {
    formError.textContent = message;
    formError.classList.remove('hidden');
};

const clearError = () => {
    formError.classList.add('hidden');
    [usernameInput, passwordInput].forEach(input => input.removeAttribute('aria-invalid'));
};

[usernameInput, passwordInput].forEach(input => input.addEventListener('input', clearError));

passwordInput.addEventListener('keyup', (e) => {
    capsWarning.classList.toggle('hidden', !e.getModifierState?.('CapsLock'));
});

loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearError();

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!username || !password) {
        if (!username) usernameInput.setAttribute('aria-invalid', 'true');
        if (!password) passwordInput.setAttribute('aria-invalid', 'true');
        showError('Please enter both your username and password.');
        (username ? passwordInput : usernameInput).focus();
        return;
    }

    UI.setLoading(submitBtn, true);
    try {
        const result = await window.api.login(username, password);
        if (result && result.success) {
            UI.setUser({ username, name: username, id: result.user.id }, rememberInput.checked);
            window.api.navigate('src/html/dashboard.html');
            return;
        }
        passwordInput.setAttribute('aria-invalid', 'true');
        showError('That username and password don\'t match. Please try again.');
        passwordInput.select();
    } catch (error) {
        console.error('Login error:', error);
        showError('Something went wrong while signing in. Please try again.');
    }
    UI.setLoading(submitBtn, false);
});

document.getElementById('signupLink').addEventListener('click', (e) => {
    e.preventDefault();
    window.api.navigate('src/html/signup.html');
});

document.getElementById('backHome').addEventListener('click', () => {
    window.api.navigate('index.html');
});
