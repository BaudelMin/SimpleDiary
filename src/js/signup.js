const signupForm = document.getElementById('signupForm');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const confirmInput = document.getElementById('confirmPassword');
const submitBtn = document.getElementById('signupSubmit');
const formError = document.getElementById('formError');
const usernameError = document.getElementById('usernameError');
const confirmError = document.getElementById('confirmError');
const strengthMeter = document.getElementById('strengthMeter');
const strengthLabel = document.getElementById('strengthLabel');
const avatarPreview = document.getElementById('avatarPreview');
const avatarInput = document.getElementById('avatarInput');
const avatarRemove = document.getElementById('avatarRemove');

const MIN_PASSWORD_LENGTH = 6;
let profileImage = null;

UI.bindThemeToggles();
UI.bindPasswordToggles();

// ---------- Profile image ----------

const openFilePicker = () => avatarInput.click();
avatarPreview.addEventListener('click', openFilePicker);
document.getElementById('avatarChoose').addEventListener('click', openFilePicker);

avatarInput.addEventListener('change', async () => {
    const file = avatarInput.files[0];
    if (!file) return;
    try {
        profileImage = await UI.resizeImage(file);
        avatarPreview.innerHTML = `<img src="${profileImage}" alt="Profile picture preview">`;
        avatarRemove.classList.remove('hidden');
    } catch (error) {
        UI.toast(error.message, 'error');
    }
    avatarInput.value = '';
});

avatarRemove.addEventListener('click', () => {
    profileImage = null;
    avatarPreview.textContent = '🙂';
    avatarRemove.classList.add('hidden');
});

// ---------- Validation ----------

const setInvalid = (input, invalid) => {
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
};

const STRENGTH_LABELS = ['Use letters, numbers and symbols for a stronger password.', 'Weak', 'Fair', 'Good', 'Strong'];

const passwordStrength = (password) => {
    if (!password) return 0;
    let score = 0;
    if (password.length >= MIN_PASSWORD_LENGTH) score++;
    if (password.length >= 10) score++;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
    if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
    return Math.max(1, score);
};

passwordInput.addEventListener('input', () => {
    const level = passwordStrength(passwordInput.value);
    strengthMeter.dataset.level = level;
    strengthLabel.textContent = STRENGTH_LABELS[level];
    passwordInput.removeAttribute('aria-invalid');
    if (confirmInput.value) validateConfirm();
});

const validateUsername = () => {
    const value = usernameInput.value.trim();
    let message = '';
    if (!value) message = 'Please choose a username.';
    else if (value.length < 3) message = 'Usernames need at least 3 characters.';
    else if (/\s/.test(value)) message = 'Usernames can\'t contain spaces.';
    usernameError.textContent = message;
    setInvalid(usernameInput, !!message);
    return !message;
};

const validatePassword = () => {
    const ok = passwordInput.value.length >= MIN_PASSWORD_LENGTH;
    setInvalid(passwordInput, !ok);
    if (!ok) strengthLabel.textContent = `Passwords need at least ${MIN_PASSWORD_LENGTH} characters.`;
    return ok;
};

const validateConfirm = () => {
    const ok = confirmInput.value === passwordInput.value && !!confirmInput.value;
    confirmError.textContent = ok ? '' : 'Passwords don\'t match.';
    setInvalid(confirmInput, !ok);
    return ok;
};

usernameInput.addEventListener('blur', () => { if (usernameInput.value) validateUsername(); });
usernameInput.addEventListener('input', () => {
    usernameError.textContent = '';
    usernameInput.removeAttribute('aria-invalid');
    formError.classList.add('hidden');
});
confirmInput.addEventListener('input', () => {
    if (confirmInput.value.length >= passwordInput.value.length) validateConfirm();
    else confirmError.textContent = '';
});

const showError = (message) => {
    formError.textContent = message;
    formError.classList.remove('hidden');
};

// ---------- Submit ----------

signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.classList.add('hidden');

    const valid = [validateUsername(), validatePassword(), validateConfirm()];
    if (valid.includes(false)) {
        signupForm.querySelector('[aria-invalid]')?.focus();
        return;
    }

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    UI.setLoading(submitBtn, true);
    try {
        const result = await window.api.addUser(username, password);
        if (!result || !result.status) {
            const message = result?.message || 'We couldn\'t create your account. Please try again.';
            if (/exist/i.test(message)) {
                usernameError.textContent = 'That username is already taken. Try another one.';
                usernameInput.setAttribute('aria-invalid', 'true');
                usernameInput.focus();
            } else {
                showError(message);
            }
            UI.setLoading(submitBtn, false);
            return;
        }

        // add-user doesn't return the new user's id, so sign in to get it
        const login = await window.api.login(username, password);
        if (!login || !login.success) {
            UI.toast('Account created! Please sign in.', 'success');
            setTimeout(() => window.api.navigate('src/html/login.html'), 900);
            return;
        }

        if (profileImage) UI.setAvatar(username, profileImage);
        UI.setUser({ username, name: username, id: login.user.id }, false);
        window.api.navigate('src/html/dashboard.html');
    } catch (error) {
        console.error('Sign-up error:', error);
        showError('Something went wrong while creating your account. Please try again.');
        UI.setLoading(submitBtn, false);
    }
});

document.getElementById('loginLink').addEventListener('click', (e) => {
    e.preventDefault();
    window.api.navigate('src/html/login.html');
});

document.getElementById('backHome').addEventListener('click', () => {
    window.api.navigate('index.html');
});
