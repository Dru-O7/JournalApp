package io.github.druo7.journal.scheduler;

import io.github.druo7.journal.IntegrationTest;
import io.github.druo7.journal.crypto.DataCipher;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mail.MailSendException;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class WeeklyReportJobTest extends IntegrationTest {
    @Autowired
    WeeklyReportJob job;
    @Autowired
    DataCipher cipher;

    private String signupWithRatings(String name, String email, boolean optIn, int... ratings) throws Exception {
        String body = """
                {"username":"%s","authKey":"%s","wrappedKey":"eA==","wrappedKeyIv":"AAAAAAAAAAAAAAAA","email":"%s","weeklyReport":%s}
                """.formatted(name, "a".repeat(64), email, optIn);
        String json = mvc.perform(post("/api/v1/auth/signup").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String token = com.jayway.jsonpath.JsonPath.read(json, "$.token");
        for (int r : ratings) {
            // one entry per day: move earlier entries back a day (still inside the report's 7-day window)
            jdbc.update("UPDATE journal_entries SET entry_date = entry_date - 1, created_at = created_at - interval '1 day', "
                    + "locks_at = locks_at - interval '1 day' WHERE user_id = (SELECT id FROM users WHERE username = ?)", name);
            mvc.perform(post("/api/v1/entries").header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                            .content("{\"id\":\"%s\",\"timeZone\":\"UTC\",\"ciphertext\":\"eA==\",\"iv\":\"AAAAAAAAAAAAAAAA\",\"reportRating\":%d}"
                                    .formatted(UUID.randomUUID(), r)))
                    .andExpect(status().isCreated());
        }
        return name;
    }

    @Test
    void sendsAverageRatingOnlyToOptedInUsers() throws Exception {
        signupWithRatings("rep_a" + System.nanoTime() % 10000, "a@example.com", true, 2, 5, 4);
        signupWithRatings("rep_b" + System.nanoTime() % 10000, "b@example.com", false, 1);

        job.run();

        verify(emailService).send(eq("a@example.com"), anyString(), contains("You rated 3 days in the last week. Your average was 3.7 out of 5 (good)."));
        verify(emailService, never()).send(eq("b@example.com"), anyString(), anyString());
    }

    @Test
    void oneFailingUserDoesNotStopTheOthers() throws Exception {
        signupWithRatings("rep_c" + System.nanoTime() % 10000, "c@example.com", true, 5);
        signupWithRatings("rep_d" + System.nanoTime() % 10000, "d@example.com", true, 2);
        doThrow(new MailSendException("smtp down")).when(emailService).send(eq("c@example.com"), anyString(), anyString());

        job.run();

        verify(emailService).send(eq("d@example.com"), anyString(), contains("bad: 1"));
    }

    @Test
    void usersWithoutRatingsThisWeekGetNoEmail() throws Exception {
        signupWithRatings("rep_e" + System.nanoTime() % 10000, "e@example.com", true);
        job.run();
        verify(emailService, never()).send(eq("e@example.com"), anyString(), anyString());
    }

    @Test
    void bodyListsRatingsFromBestToWorst() {
        String body = WeeklyReportJob.body("sam", List.of(1, 5, 3, 5));
        assertThat(body).contains("You rated 4 days").contains("average was 3.5 out of 5 (good)");
        assertThat(body.indexOf("great: 2")).isLessThan(body.indexOf("okay: 1"));
        assertThat(body.indexOf("okay: 1")).isLessThan(body.indexOf("awful: 1"));
        assertThat(body).doesNotContain("good: ").doesNotContain("bad: ");
    }

    @Test
    void averageIsRoundedToOneDecimal() {
        assertThat(WeeklyReportJob.average(List.of(4, 4, 5))).isEqualTo(4.3);
        assertThat(WeeklyReportJob.average(List.of(1))).isEqualTo(1.0);
    }
}
