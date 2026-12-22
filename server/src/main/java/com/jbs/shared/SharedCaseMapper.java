package com.jbs.shared;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface SharedCaseMapper extends BaseMapper<SharedCase> {
    @Insert("INSERT INTO shared_report (slug, reason, created_at) VALUES (#{slug}, #{reason}, #{createdAt})")
    int insertReport(@Param("slug") String slug, @Param("reason") String reason,
                     @Param("createdAt") java.time.LocalDateTime createdAt);
}
