package com.jbs.sync;

import java.time.LocalDateTime;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface UserSyncMapper {

    @Select("SELECT user_id, kind, payload, version, updated_at FROM user_sync "
            + "WHERE user_id = #{userId} AND kind = #{kind}")
    UserSync selectOne(@Param("userId") long userId, @Param("kind") String kind);

    /** 同一 (user_id, kind) 行锁：把并发 PUT 串行化，避免两个请求同时通过版本比较 */
    @Select("SELECT user_id, kind, payload, version, updated_at FROM user_sync "
            + "WHERE user_id = #{userId} AND kind = #{kind} FOR UPDATE")
    UserSync selectForUpdate(@Param("userId") long userId, @Param("kind") String kind);

    @Insert("INSERT INTO user_sync (user_id, kind, payload, version, updated_at) "
            + "VALUES (#{userId}, #{kind}, #{payload}, #{version}, #{updatedAt})")
    int insert(UserSync row);

    /** CAS：只有版本仍是 prevVersion 才更新（影响行数 0 = 被别的请求抢先） */
    @Update("UPDATE user_sync SET payload = #{payload}, version = #{version}, updated_at = #{updatedAt} "
            + "WHERE user_id = #{userId} AND kind = #{kind} AND version = #{prevVersion}")
    int casUpdate(@Param("userId") long userId, @Param("kind") String kind,
                  @Param("payload") String payload, @Param("version") long version,
                  @Param("updatedAt") LocalDateTime updatedAt, @Param("prevVersion") long prevVersion);
}
