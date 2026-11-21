package io.github.druo7.journal.controller;

import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import io.github.druo7.journal.dto.AuthDtos.*;
import io.github.druo7.journal.service.UserService;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "Auth", description = "Sign up and log in")
public class AuthController {
    private final UserService userService;

    public AuthController(UserService userService) {
        this.userService = userService;
    }

    @PostMapping("/signup")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse signup(@Valid @RequestBody SignupRequest req) {
        return userService.signup(req);
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest req, HttpServletRequest http) {
        return userService.login(req, http.getRemoteAddr());
    }

    /** Forgotten password, step 1: returns the data key wrapped for the recovery code. */
    @PostMapping("/recovery/start")
    public RecoveryStartResponse startRecovery(@Valid @RequestBody RecoveryStartRequest req, HttpServletRequest http) {
        return userService.startRecovery(req, http.getRemoteAddr());
    }

    /** Step 2: sets the new password (re-wrapped key) and a new recovery code; signs in. */
    @PostMapping("/recovery/complete")
    public AuthResponse completeRecovery(@Valid @RequestBody RecoveryCompleteRequest req, HttpServletRequest http) {
        return userService.completeRecovery(req, http.getRemoteAddr());
    }
}
