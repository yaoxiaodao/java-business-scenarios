package com.jbs.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AuthDtos {
    private AuthDtos() {}

    public record Credentials(
            @NotBlank @Size(min = 3, max = 32) String username,
            @NotBlank @Size(min = 6, max = 64) String password) {}

    public record TokenResponse(String token, String username, String expiresAt) {}

    public record MeResponse(long id, String username) {}
}
